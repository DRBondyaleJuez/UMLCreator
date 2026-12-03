import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { applyOpsToFile, createDiagram } from './agent.js';
import { startStudioServer, type StudioServer, type WorkspaceEvent } from './studioServer.js';

let server: StudioServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function setup() {
  const root = mkdtempSync(join(tmpdir(), 'studio-server-'));
  await createDiagram(join(root, 'docs', 'a.diagram.yaml'), { type: 'class', title: 'A' });
  writeFileSync(join(root, 'notes.md'), '# not a diagram');
  server = await startStudioServer({ root, port: 0, staticDir: null });
  return { root, base: server.url };
}

/** The next workspace event that matches, or a timeout error. */
function nextEvent(
  socket: WebSocket,
  match: (event: WorkspaceEvent) => boolean,
  timeout = 3000,
): Promise<{ event: WorkspaceEvent; ms: number }> {
  const started = Date.now();
  return new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error('no event in time')), timeout);
    socket.on('message', (data) => {
      const event = JSON.parse(String(data)) as WorkspaceEvent;
      if (match(event)) {
        clearTimeout(timer);
        done({ event, ms: Date.now() - started });
      }
    });
  });
}

describe('dstudio studio server', () => {
  it('lists, reads and saves diagram files in the workspace', async () => {
    const { root, base } = await setup();
    const info = await (await fetch(`${base}/api/workspace`)).json();
    expect(info.files).toEqual(['docs/a.diagram.yaml']);

    const text = await (await fetch(`${base}/api/file?path=docs/a.diagram.yaml`)).text();
    expect(text).toContain('title: A');

    const changed = text.replace('title: A', 'title: Ä – cambiado');
    const put = await fetch(`${base}/api/file?path=docs/a.diagram.yaml`, {
      method: 'PUT',
      body: changed,
    });
    expect(put.status).toBe(204);
    expect(readFileSync(join(root, 'docs/a.diagram.yaml'), 'utf8')).toBe(changed);
  });

  it('refuses paths outside the workspace or that are not diagrams', async () => {
    const { base } = await setup();
    for (const path of ['../fuera.diagram.yaml', 'notes.md', '']) {
      const response = await fetch(`${base}/api/file?path=${encodeURIComponent(path)}`);
      expect(response.status).toBe(400);
    }
  });

  it('pushes a change made on disk (e.g. by an agent) to the studio within a second', async () => {
    const { root, base } = await setup();
    const socket = new WebSocket(`${base.replace('http', 'ws')}/api/watch`);
    await new Promise((done) => socket.once('open', done));
    const received = nextEvent(socket, (e) => e.type === 'changed');
    await applyOpsToFile(join(root, 'docs/a.diagram.yaml'), [
      { op: 'addElement', element: { id: 'pago', kind: 'class', name: 'Pago' } },
    ]);
    const { event, ms } = await received;
    expect(event).toMatchObject({ type: 'changed', path: 'docs/a.diagram.yaml' });
    expect(event.type === 'changed' && event.text).toContain('id: pago');
    expect(ms).toBeLessThan(1000);
    socket.close();
  });

  it('announces new diagram files', async () => {
    const { root, base } = await setup();
    const socket = new WebSocket(`${base.replace('http', 'ws')}/api/watch`);
    await new Promise((done) => socket.once('open', done));
    const received = nextEvent(socket, (e) => e.type === 'added');
    await createDiagram(join(root, 'b.diagram.yaml'), { type: 'flowchart', title: 'B' });
    expect((await received).event).toEqual({ type: 'added', path: 'b.diagram.yaml' });
    socket.close();
  });
});
