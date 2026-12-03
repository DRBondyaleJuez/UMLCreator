import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

describe('undo, redo and autosave', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('undoes and redoes each applied batch as one step', async () => {
    const { store, backend } = setup();
    await store.getState().openWorkspace(backend);
    const original = store.getState().doc;
    store.getState().apply([
      { op: 'pin', id: 'aprobar', x: 10, y: 20 },
      { op: 'pin', id: 'rechazar', x: 10, y: 120 },
    ]);
    store.getState().apply([{ op: 'setMeta', changes: { title: 'Otro' } }]);
    expect(store.getState().undoStack).toHaveLength(2);

    store.getState().undo();
    expect(store.getState().doc?.title).toBe('Proceso de devolución');
    expect(store.getState().doc?.layout?.pinned).toEqual({
      aprobar: { x: 10, y: 20 },
      rechazar: { x: 10, y: 120 },
    });
    store.getState().undo();
    expect(store.getState().doc).toEqual(original);
    expect(store.getState().dirty).toBe(false);

    store.getState().redo();
    store.getState().redo();
    expect(store.getState().doc?.title).toBe('Otro');
    expect(store.getState().redoStack).toHaveLength(0);
  });

  it('can undo back into a state that had an error', async () => {
    const { store, backend } = setup({
      'roto.diagram.yaml': proceso.replace('to: verificar', 'to: verificr'),
    });
    await store.getState().openWorkspace(backend);
    expect(store.getState().issues.some((i) => i.severity === 'error')).toBe(true);
    // Fixing the reference is allowed; undoing the fix brings the error back.
    store.getState().apply([{ op: 'updateRelation', id: 'f2', changes: { to: 'verificar' } }]);
    expect(store.getState().issues.some((i) => i.severity === 'error')).toBe(false);
    store.getState().undo();
    expect(store.getState().doc?.relations.find((r) => r.id === 'f2')?.to).toBe('verificr');
  });

  it('a new change clears the redo stack', async () => {
    const { store, backend } = setup();
    await store.getState().openWorkspace(backend);
    store.getState().apply([{ op: 'setMeta', changes: { title: 'Uno' } }]);
    store.getState().undo();
    store.getState().apply([{ op: 'setMeta', changes: { title: 'Dos' } }]);
    expect(store.getState().redoStack).toEqual([]);
  });

  it('saves automatically one second after the last change', async () => {
    vi.useFakeTimers();
    const { store, backend, writes } = setup();
    await store.getState().openWorkspace(backend);
    store.getState().apply([{ op: 'setMeta', changes: { title: 'Uno' } }]);
    await vi.advanceTimersByTimeAsync(500);
    store.getState().apply([{ op: 'setMeta', changes: { title: 'Dos' } }]);
    await vi.advanceTimersByTimeAsync(900);
    expect(writes).toHaveLength(0);
    expect(store.getState().saveState).toBe('unsaved');
    await vi.advanceTimersByTimeAsync(200);
    expect(writes).toHaveLength(1);
    expect(writes[0]![1]).toContain('title: Dos');
    expect(store.getState().saveState).toBe('saved');
  });

  it('does not autosave where saving would download a file', async () => {
    vi.useFakeTimers();
    const writes: string[] = [];
    const backend = memoryBackend(
      'Descargas',
      { 'a.diagram.yaml': proceso },
      { canWriteInPlace: false, onWrite: (path) => writes.push(path) },
    );
    const store = createStudioStore();
    await store.getState().openWorkspace(backend);
    store.getState().apply([{ op: 'setMeta', changes: { title: 'Uno' } }]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(writes).toEqual([]);
  });

  it('keeps unsaved work when saving fails', async () => {
    const backend = memoryBackend('Roto', { 'a.diagram.yaml': proceso });
    backend.write = async () => {
      throw new Error('disk full');
    };
    const store = createStudioStore();
    await store.getState().openWorkspace(backend);
    store.getState().apply([{ op: 'setMeta', changes: { title: 'Uno' } }]);
    await store.getState().save();
    expect(store.getState()).toMatchObject({ saveState: 'failed', dirty: true });
    expect(store.getState().doc?.title).toBe('Uno');
    expect(store.getState().message).toContain('disk full');
  });
});

describe('source text', () => {
  it('applies valid text as one undoable change', async () => {
    const { store, backend } = setup();
    await store.getState().openWorkspace(backend);
    const text = store.getState().text().replace('name: Aprobar devolución', 'name: Aprobar ¡ya!');
    expect(store.getState().applyText(text).applied).toBe(true);
    expect(store.getState().doc?.elements.find((e) => e.id === 'aprobar')?.name).toBe(
      'Aprobar ¡ya!',
    );
    expect(store.getState().sourceIssues).toBeNull();
    store.getState().undo();
    expect(store.getState().doc?.elements.find((e) => e.id === 'aprobar')?.name).toBe(
      'Aprobar devolución',
    );
  });

  it('keeps the last valid document when the text is broken, and reports why', async () => {
    const { store, backend } = setup();
    await store.getState().openWorkspace(backend);
    const before = store.getState().doc;
    for (const broken of [
      'elements: [',
      'version: 1\nid: x\n',
      proceso.replace('to: verificar', 'to: nadie'),
    ]) {
      const result = store.getState().applyText(broken);
      expect(result.applied).toBe(false);
      expect(store.getState().doc).toBe(before);
      expect(store.getState().sourceIssues?.length).toBeGreaterThan(0);
    }
  });

  it('opens a file that failed to load once its text is fixed', async () => {
    const broken = proceso.replace('type: flowchart', 'type: flujo');
    const { store, backend } = setup({ 'a.diagram.yaml': broken });
    await store.getState().openWorkspace(backend);
    expect(store.getState().doc).toBeNull();
    expect(store.getState().applyText(proceso).applied).toBe(true);
    expect(store.getState()).toMatchObject({ loadFailure: null, dirty: true });
    expect(store.getState().text()).toBe(proceso);
  });

  it('does not record a step when the text means the same document', async () => {
    const { store, backend } = setup();
    await store.getState().openWorkspace(backend);
    const reformatted = store.getState().text().replace('direction: right', 'direction:   right');
    store.getState().applyText(reformatted);
    expect(store.getState().undoStack).toEqual([]);
  });
});
