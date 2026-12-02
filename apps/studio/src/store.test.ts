import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createStudioStore } from './store.js';
import { memoryBackend } from './workspace/backend.js';

const tienda = readFileSync(
  new URL('../../../examples/class-tienda-pedidos.diagram.yaml', import.meta.url),
  'utf8',
);
const proceso = readFileSync(
  new URL('../../../examples/flowchart-devolucion.diagram.yaml', import.meta.url),
  'utf8',
);

function setup(
  files: Record<string, string> = { 'b/tienda.diagram.yaml': tienda, 'a.diagram.yaml': proceso },
) {
  const writes: [string, string][] = [];
  const backend = memoryBackend(
    'Prueba',
    { ...files, 'notas.md': '# no es un diagrama' },
    {
      onWrite: (path, text) => writes.push([path, text]),
    },
  );
  return { store: createStudioStore(), backend, writes };
}

describe('studio store', () => {
  it('opens a workspace, lists only diagram files and opens the first', async () => {
    const { store, backend } = setup();
    await store.getState().openWorkspace(backend);
    const state = store.getState();
    expect(state.files).toEqual(['a.diagram.yaml', 'b/tienda.diagram.yaml']);
    expect(state.path).toBe('a.diagram.yaml');
    expect(state.doc?.title).toBe('Proceso de devolución');
    expect(state.dirty).toBe(false);
  });

  it('changes the diagram only through applyOps and tracks unsaved changes', async () => {
    const { store, backend } = setup();
    await store.getState().openWorkspace(backend);
    await store.getState().openFile('b/tienda.diagram.yaml');

    const result = store
      .getState()
      .apply([{ op: 'addElement', element: { id: 'pago', kind: 'class', name: 'Pago' } }]);
    expect(result?.ok).toBe(true);
    expect(store.getState().doc?.elements.map((e) => e.id)).toContain('pago');
    expect(store.getState().dirty).toBe(true);

    // Undoing by hand brings the text back to the saved version: no longer dirty.
    store.getState().apply(result!.inverseOps);
    expect(store.getState().dirty).toBe(false);
  });

  it('keeps the document when a change is rejected, and says why', async () => {
    const { store, backend } = setup();
    await store.getState().openWorkspace(backend);
    const before = store.getState().doc;
    const result = store
      .getState()
      .apply([
        { op: 'addRelation', relation: { id: 'x', kind: 'flow', from: 'solicitar', to: 'nada' } },
      ]);
    expect(result?.ok).toBe(false);
    expect(store.getState().doc).toBe(before);
    expect(store.getState().message).toMatch(/nada/);
  });

  it('saves canonical text, Spanish intact, with the leading comment', async () => {
    const { store, backend, writes } = setup();
    await store.getState().openWorkspace(backend);
    store.getState().apply([{ op: 'setMeta', changes: { title: 'Devoluciones – versión 2' } }]);
    await store.getState().save();
    expect(writes).toHaveLength(1);
    const [path, text] = writes[0]!;
    expect(path).toBe('a.diagram.yaml');
    expect(text).toBe(
      proceso.replace('title: Proceso de devolución', 'title: Devoluciones – versión 2'),
    );
    expect(store.getState().dirty).toBe(false);
    expect(store.getState().message).toBe('Saved a.diagram.yaml');
  });

  it('reports a file that is not a valid diagram instead of opening it', async () => {
    const { store, backend } = setup({
      'roto.diagram.yaml': 'version: 1\nid: roto\ntype: clase\n',
    });
    await store.getState().openWorkspace(backend);
    const state = store.getState();
    expect(state.doc).toBeNull();
    expect(state.loadFailure?.issues.length).toBeGreaterThan(0);
    expect(state.text()).toContain('type: clase');
  });

  it('drops deleted items from the selection', async () => {
    const { store, backend } = setup();
    await store.getState().openWorkspace(backend);
    store.getState().select(['aprobar', 'f10']);
    store.getState().apply([{ op: 'removeElement', id: 'aprobar' }]);
    expect(store.getState().selection).toEqual([]);
  });
});
