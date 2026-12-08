import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFromYDoc, writeToYDoc } from '@diagram/collab';
import { applyOps, readDiagram, writeDiagram, type DiagramDocument } from '@diagram/core';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { applyOpsToFile, createDiagram } from './agent.js';
import { startStudioServer, type StudioServer } from './studioServer.js';

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const FILE = 'docs/pedidos.diagram.yaml';

async function setup(collab = true) {
  const root = mkdtempSync(join(tmpdir(), 'studio-collab-'));
  await createDiagram(join(root, FILE), { type: 'class', title: 'Pedidos ¿ñ?' });
  const server = await startStudioServer({ root, port: 0, staticDir: null, collab });
  cleanups.push(() => server.close());
  return { root, server, file: join(root, FILE) };
}

/** A studio's side of the connection: a Y.Doc plus the y-websocket provider, as the browser has. */
async function join_(server: StudioServer, path = FILE) {
  const ydoc = new Y.Doc();
  const provider = new WebsocketProvider(
    `${server.url.replace('http', 'ws')}/collab`,
    encodeURIComponent(path),
    ydoc,
    { WebSocketPolyfill: WebSocket as never, disableBc: true },
  );
  cleanups.push(() => {
    provider.destroy();
    ydoc.destroy();
  });
  await new Promise<void>((done, fail) => {
    const timer = setTimeout(() => fail(new Error('did not sync')), 5000);
    provider.once('sync', () => {
      clearTimeout(timer);
      done();
    });
  });
  return { ydoc, provider };
}

async function until(check: () => boolean, what: string, timeout = 5000) {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeout) throw new Error(`timed out waiting for ${what}`);
    await new Promise((done) => setTimeout(done, 20));
  }
}

const read = (ydoc: Y.Doc) => readFromYDoc(ydoc).doc as DiagramDocument;

function save(server: StudioServer, text = 'ignored', collabSave = true) {
  return fetch(`${server.url}/api/file?path=${encodeURIComponent(FILE)}`, {
    method: 'PUT',
    body: text,
    headers: collabSave ? { 'x-collab-save': '1' } : {},
  });
}

describe('dstudio studio --collab', () => {
  it('seeds the room from the file and shares edits between two clients', async () => {
    const { server } = await setup();
    const a = await join_(server);
    const b = await join_(server);
    expect(read(a.ydoc).title).toBe('Pedidos ¿ñ?');
    expect(read(b.ydoc).title).toBe('Pedidos ¿ñ?');

    const edited = applyOps(read(a.ydoc), [
      { op: 'addElement', element: { id: 'pago', kind: 'class', name: 'Pago – envío' } },
    ]);
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    writeToYDoc(a.ydoc, edited.doc);
    await until(() => read(b.ydoc).elements.some((e) => e.id === 'pago'), 'the edit on B');
    expect(read(b.ydoc).elements.find((e) => e.id === 'pago')?.name).toBe('Pago – envío');
  });

  it('merges simultaneous edits to different elements', async () => {
    const { server } = await setup();
    const a = await join_(server);
    const b = await join_(server);
    const add = (ydoc: Y.Doc, id: string) => {
      const result = applyOps(read(ydoc), [
        { op: 'addElement', element: { id, kind: 'class', name: id } },
      ]);
      if (result.ok) writeToYDoc(ydoc, result.doc);
    };
    add(a.ydoc, 'uno');
    add(b.ydoc, 'dos');
    await until(
      () => ['uno', 'dos'].every((id) => read(a.ydoc).elements.some((e) => e.id === id)),
      'both elements on A',
    );
    await until(() => read(b.ydoc).elements.length === 2, 'both elements on B');
    expect(writeDiagram(read(a.ydoc))).toBe(writeDiagram(read(b.ydoc)));
  });

  it('shows who is here through awareness, and forgets them when they leave', async () => {
    const { server } = await setup();
    const a = await join_(server);
    const b = await join_(server);
    a.provider.awareness.setLocalStateField('user', { name: 'Ana', color: '#e5484d' });
    await until(
      () =>
        [...b.provider.awareness.getStates().values()].some(
          (state) => (state as { user?: { name: string } }).user?.name === 'Ana',
        ),
      'Ana on B',
    );
    a.provider.destroy();
    await until(() => b.provider.awareness.getStates().size === 1, 'Ana to leave');
  });

  it('saves the deterministic YAML once, however many studios save', async () => {
    const { server, file } = await setup();
    const a = await join_(server);
    const b = await join_(server);
    const edited = applyOps(read(a.ydoc), [
      { op: 'addElement', element: { id: 'envio', kind: 'class', name: 'Envío' } },
    ]);
    if (!edited.ok) throw new Error('rejected');
    writeToYDoc(a.ydoc, edited.doc);
    await until(() => read(b.ydoc).elements.length === 1, 'the edit on B');

    expect((await save(server)).status).toBe(204);
    const expected = writeDiagram(edited.doc);
    expect(readFileSync(file, 'utf8')).toBe(expected);

    // The second studio saves the same content: the file is not written again.
    const written = statSync(file).mtimeMs;
    await new Promise((done) => setTimeout(done, 30));
    expect((await save(server)).status).toBe(204);
    expect(statSync(file).mtimeMs).toBe(written);
    // And what is on disk is what a plain read-write round trip gives.
    const again = readDiagram(readFileSync(file, 'utf8'));
    expect(writeDiagram(again.doc as DiagramDocument)).toBe(expected);

    // Our own save coming back through the file watcher must not disturb the room.
    await new Promise((done) => setTimeout(done, 400));
    expect(read(a.ydoc).elements.map((e) => e.id)).toEqual(['envio']);
  });

  it('merges a change made on disk (an agent) into the room instead of reloading', async () => {
    const { server, file } = await setup();
    const a = await join_(server);
    const b = await join_(server);
    await applyOpsToFile(file, [
      { op: 'addElement', element: { id: 'agente', kind: 'class', name: 'Hecho por un agente' } },
    ]);
    await until(() => read(a.ydoc).elements.some((e) => e.id === 'agente'), 'agent edit on A');
    await until(() => read(b.ydoc).elements.some((e) => e.id === 'agente'), 'agent edit on B');
  });

  it('keeps working after the first save: later edits are saved too', async () => {
    const { server, file } = await setup();
    const a = await join_(server);
    for (const id of ['uno', 'dos']) {
      const result = applyOps(read(a.ydoc), [
        { op: 'addElement', element: { id, kind: 'class', name: id } },
      ]);
      if (!result.ok) throw new Error('rejected');
      writeToYDoc(a.ydoc, result.doc);
      expect((await save(server)).status).toBe(204);
      await new Promise((done) => setTimeout(done, 300)); // let the watcher see our own write
    }
    expect(readFromYDoc(a.ydoc).doc?.elements.map((e) => e.id)).toEqual(['uno', 'dos']);
    expect(readFileSync(file, 'utf8')).toContain('id: dos');
  });

  it('saves a new file sent before its room has any content (a diagram just created)', async () => {
    const { server, root } = await setup();
    const path = 'nuevo.diagram.yaml';
    const empty = await join_(server, path); // the room opens, but there is no file to seed it
    expect(readFromYDoc(empty.ydoc).doc).toBeNull();
    const text = writeDiagram({
      version: 1,
      id: 'nuevo',
      type: 'class',
      title: 'Nuevo – ¿sí?',
      elements: [],
      relations: [],
    } as DiagramDocument);
    const put = await fetch(`${server.url}/api/file?path=${path}`, {
      method: 'PUT',
      body: text,
      headers: { 'x-collab-save': '1' },
    });
    expect(put.status).toBe(204);
    expect(readFileSync(join(root, path), 'utf8')).toBe(text);
  });

  it('is off by default: no collaboration endpoint and no flag', async () => {
    const { server } = await setup(false);
    const info = await (await fetch(`${server.url}/api/workspace`)).json();
    expect(info.collab).toBe(false);
    const socket = new WebSocket(
      `${server.url.replace('http', 'ws')}/collab/${encodeURIComponent(FILE)}`,
    );
    const failed = await new Promise<boolean>((done) => {
      socket.once('open', () => done(false));
      socket.once('error', () => done(true));
    });
    expect(failed).toBe(true);
  });

  it('refuses rooms outside the workspace', async () => {
    const { server } = await setup();
    const socket = new WebSocket(
      `${server.url.replace('http', 'ws')}/collab/${encodeURIComponent('../fuera.diagram.yaml')}`,
    );
    const failed = await new Promise<boolean>((done) => {
      socket.once('open', () => done(false));
      socket.once('error', () => done(true));
    });
    expect(failed).toBe(true);
  });
});
