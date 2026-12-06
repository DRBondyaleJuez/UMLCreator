// Two studio stores in one process, joined to one real `dstudio studio --collab` server.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeDiagram } from '@diagram/core';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createDiagram } from '../../../../packages/cli/src/agent.js';
import { startStudioServer } from '../../../../packages/cli/src/studioServer.js';
import { createStudioStore, type StudioStore } from '../store.js';
import { connectServer } from '../workspace/serverBackend.js';
import { collabStore } from './presence.js';
import { startCollab } from './session.js';

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function until(check: () => boolean, what: string, timeout = 5000) {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeout) throw new Error(`timed out waiting for ${what}`);
    await new Promise((done) => setTimeout(done, 20));
  }
}

async function studio(base: string, name: string): Promise<StudioStore> {
  const store = createStudioStore({ autosaveDelay: 50 });
  cleanups.push(startCollab(store, { WebSocketPolyfill: WebSocket as never, name }));
  const backend = await connectServer(base);
  if (!backend) throw new Error('no server');
  await store.getState().openWorkspace(backend);
  return store;
}

describe('studio collaboration session', () => {
  it('shares edits between two studios, and one save writes the deterministic file', async () => {
    const root = mkdtempSync(join(tmpdir(), 'studio-session-'));
    const file = join(root, 'pedidos.diagram.yaml');
    await createDiagram(file, { type: 'class', title: 'Pedidos ¿ñ?' });
    const server = await startStudioServer({ root, port: 0, staticDir: null, collab: true });
    cleanups.push(() => server.close());

    expect((await connectServer(server.url))?.collab?.url).toMatch(
      /^ws:\/\/127\.0\.0\.1:\d+\/collab$/,
    );

    const a = await studio(server.url, 'Ana');
    await until(() => collabStore.getState().status === 'online', 'Ana online');
    const b = await studio(server.url, 'Beto');
    await until(() => collabStore.getState().status === 'online', 'Beto online');

    // Ana adds an element; it appears for Beto without any reload.
    a.getState().apply([
      { op: 'addElement', element: { id: 'pedido', kind: 'class', name: 'Pedido ñandú' } },
    ]);
    await until(
      () => b.getState().doc?.elements.some((e) => e.id === 'pedido') ?? false,
      'Beto sees it',
    );
    expect(b.getState().doc?.elements[0]?.name).toBe('Pedido ñandú');

    // At the same moment Beto adds a different one; both studios end with both.
    a.getState().apply([
      { op: 'addElement', element: { id: 'cliente', kind: 'class', name: 'Cliente' } },
    ]);
    b.getState().apply([
      { op: 'addElement', element: { id: 'envio', kind: 'class', name: 'Envío' } },
    ]);
    const ids = (s: StudioStore) =>
      s
        .getState()
        .doc?.elements.map((e) => e.id)
        .sort()
        .join(',');
    await until(
      () => ids(a) === 'cliente,envio,pedido' && ids(b) === 'cliente,envio,pedido',
      'merge',
    );
    expect(a.getState().text()).toBe(b.getState().text());

    // Both autosave; the file ends up holding the shared content, in canonical form.
    await until(
      () => a.getState().saveState === 'saved' && b.getState().saveState === 'saved',
      'both saved',
    );
    await until(() => readFileSync(file, 'utf8') === a.getState().text(), 'file on disk');
    const doc = a.getState().doc;
    expect(readFileSync(file, 'utf8')).toBe(writeDiagram(doc!));

    // Undo stays yours: Beto's undo removes his element only, and Ana sees it go.
    b.getState().undo();
    await until(() => ids(a) === 'cliente,pedido', 'undo seen by Ana');
  });

  it('does nothing when the server has no collaboration', async () => {
    const root = mkdtempSync(join(tmpdir(), 'studio-session-off-'));
    await createDiagram(join(root, 'a.diagram.yaml'), { type: 'class', title: 'A' });
    const server = await startStudioServer({ root, port: 0, staticDir: null });
    cleanups.push(() => server.close());
    expect((await connectServer(server.url))?.collab).toBeUndefined();
    const store = await studio(server.url, 'Solo');
    expect(collabStore.getState().status).toBe('off');
    store.getState().apply([{ op: 'setMeta', changes: { title: 'Cambiado' } }]);
    expect(store.getState().doc?.title).toBe('Cambiado');
  });
});
