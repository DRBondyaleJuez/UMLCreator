import { describe, expect, it } from 'vitest';
import { devolucionFlowchart, tiendaClassDiagram } from './__fixtures__/documents.js';
import { applyOps, OPERATION_NAMES, type Operation } from './ops.js';
import type { ClassDocument, DiagramDocument } from './schema.js';
import { normalizeDiagram, writeDiagram } from './yaml.js';

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

/** Apply ops, assert success, then apply the inverse and assert we're back to the original. */
function applyAndUndo(doc: DiagramDocument, ops: Operation[]) {
  const original = deepFreeze(doc);
  const result = applyOps(original, ops);
  expect(
    result.issues.filter((i) => i.severity === 'error'),
    JSON.stringify(result.issues),
  ).toEqual([]);
  expect(result.ok).toBe(true);
  const undone = applyOps(result.doc, result.inverseOps);
  expect(undone.ok, JSON.stringify(undone.issues)).toBe(true);
  expect(undone.doc).toEqual(normalizeDiagram(original));
  expect(writeDiagram(undone.doc)).toBe(writeDiagram(original));
  return result;
}

const pago = { id: 'pago', kind: 'class', name: 'Pago', attributes: ['+importe: Double'] };

describe('every operation applies and undoes', () => {
  it('addElement (appended or at an index)', () => {
    const r = applyAndUndo(tiendaClassDiagram(), [
      { op: 'addElement', element: pago },
      {
        op: 'addElement',
        element: { id: 'devolucion', kind: 'class', name: 'Devolucion' },
        index: 0,
      },
    ]);
    expect(r.doc.elements.map((e) => e.id)).toEqual([
      'devolucion',
      'cliente',
      'pedido',
      'item-pedido',
      'producto',
      'pago',
    ]);
  });

  it('updateElement sets and removes fields', () => {
    const r = applyAndUndo(tiendaClassDiagram(), [
      { op: 'updateElement', id: 'pedido', changes: { stereotype: 'aggregate', methods: null } },
    ]);
    const pedido = r.doc.elements.find(
      (e) => e.id === 'pedido',
    ) as ClassDocument['elements'][number];
    expect(pedido.stereotype).toBe('aggregate');
    expect(pedido.methods).toBeUndefined();
  });

  it('removeElement also removes its relations, step references and pin', () => {
    const r = applyAndUndo(tiendaClassDiagram(), [{ op: 'removeElement', id: 'producto' }]);
    expect(r.doc.relations.map((rel) => rel.id)).not.toContain('item-incluye-producto');
    expect(r.doc.layout?.pinned).toBeUndefined();
    expect(r.doc.steps?.[2]?.show).toEqual(['item-pedido', 'pedido-contiene-items']);
  });

  it('removeElement restores relations at their original positions', () => {
    const r = applyAndUndo(tiendaClassDiagram(), [{ op: 'removeElement', id: 'pedido' }]);
    expect(r.doc.relations.map((rel) => rel.id)).toEqual(['item-incluye-producto']);
  });

  it('renameElement updates relations, steps and pins', () => {
    const r = applyAndUndo(tiendaClassDiagram(), [
      { op: 'renameElement', id: 'producto', newId: 'articulo' },
    ]);
    expect(r.doc.relations[2]?.to).toBe('articulo');
    expect(r.doc.steps?.[2]?.show).toContain('articulo');
    expect(Object.keys(r.doc.layout?.pinned ?? {})).toEqual(['articulo']);
  });

  it('addRelation, updateRelation and removeRelation', () => {
    applyAndUndo(tiendaClassDiagram(), [
      { op: 'addElement', element: pago },
      {
        op: 'addRelation',
        relation: { id: 'pedido-genera-pago', kind: 'dependency', from: 'pedido', to: 'pago' },
      },
      {
        op: 'updateRelation',
        id: 'cliente-realiza-pedido',
        changes: { label: 'hace', multiplicity: null },
      },
      { op: 'removeRelation', id: 'pedido-contiene-items' },
    ]);
  });

  it('removeRelation drops it from steps', () => {
    const r = applyAndUndo(tiendaClassDiagram(), [
      { op: 'removeRelation', id: 'pedido-contiene-items' },
    ]);
    expect(r.doc.steps?.[2]?.highlight).toBeUndefined();
  });

  it('pin and unpin, with and without an earlier position', () => {
    applyAndUndo(tiendaClassDiagram(), [
      { op: 'pin', id: 'cliente', x: 10, y: 20 },
      { op: 'pin', id: 'producto', x: 0, y: 0 },
      { op: 'unpin', id: 'producto' },
    ]);
    const r = applyAndUndo(devolucionFlowchart(), [{ op: 'pin', id: 'aprobar', x: 1, y: 2 }]);
    expect(r.doc.layout?.pinned).toEqual({ aprobar: { x: 1, y: 2 } });
  });

  it('unpin of an unpinned element is a no-op', () => {
    const r = applyAndUndo(devolucionFlowchart(), [{ op: 'unpin', id: 'aprobar' }]);
    expect(r.inverseOps).toEqual([]);
  });

  it('setStyle, setLayout and setMeta', () => {
    const r = applyAndUndo(devolucionFlowchart(), [
      { op: 'setStyle', changes: { theme: 'dark', legend: true } },
      { op: 'setLayout', changes: { direction: 'down' } },
      { op: 'setMeta', changes: { title: 'Devoluciones', description: null } },
    ]);
    expect(r.doc).toMatchObject({ title: 'Devoluciones', style: { theme: 'dark' } });
    expect(r.doc.description).toBeUndefined();
  });

  it('addStep, updateStep and removeStep', () => {
    applyAndUndo(tiendaClassDiagram(), [
      { op: 'addStep', step: { show: ['producto'], note: 'Y el producto.' }, index: 1 },
      { op: 'updateStep', index: 0, changes: { note: null, highlight: ['cliente'] } },
      { op: 'removeStep', index: 3 },
    ]);
    applyAndUndo(devolucionFlowchart(), [{ op: 'addStep', step: { show: ['solicitar'] } }]);
  });

  it('a long mixed batch undoes in one go', () => {
    applyAndUndo(tiendaClassDiagram(), [
      { op: 'addElement', element: pago },
      {
        op: 'addRelation',
        relation: { id: 'r-pago', kind: 'association', from: 'pedido', to: 'pago' },
      },
      { op: 'pin', id: 'pago', x: 5, y: 5 },
      { op: 'addStep', step: { show: ['pago', 'r-pago'], highlight: ['r-pago'] } },
      { op: 'renameElement', id: 'pago', newId: 'pago-tarjeta' },
      { op: 'removeElement', id: 'cliente' },
      { op: 'updateElement', id: 'pedido', changes: { name: 'Orden' } },
      { op: 'removeElement', id: 'pago-tarjeta' },
      { op: 'setStyle', changes: { legend: null } },
    ]);
  });
});

describe('applyOps is pure and atomic', () => {
  it('never modifies the input document', () => {
    const doc = deepFreeze(tiendaClassDiagram());
    const snapshot = JSON.stringify(doc);
    applyOps(doc, [{ op: 'removeElement', id: 'pedido' }]);
    expect(JSON.stringify(doc)).toBe(snapshot);
  });

  it('rejects the whole batch when one operation fails, and returns the original document', () => {
    const doc = tiendaClassDiagram();
    const result = applyOps(doc, [
      { op: 'addElement', element: pago },
      { op: 'removeElement', id: 'prodcto' },
    ]);
    expect(result.ok).toBe(false);
    expect(result.doc).toBe(doc);
    expect(result.inverseOps).toEqual([]);
    expect(result.issues[0]).toMatchObject({
      code: 'invalid-operation',
      path: 'ops[1]',
      fix: "Use 'producto'.",
    });
    expect(result.issues[0]!.message).toContain('Nothing was changed');
  });

  it('rejects a batch that would introduce an error', () => {
    const result = applyOps(tiendaClassDiagram(), [
      {
        op: 'addRelation',
        relation: { id: 'r', kind: 'association', from: 'pedido', to: 'pagoo' },
      },
    ]);
    expect(result.ok).toBe(false);
    expect(result.issues[0]).toMatchObject({ code: 'unknown-reference', path: 'relations[3].to' });
  });

  it('replaceDocument swaps the whole document, and its inverse brings the old one back', () => {
    const before = tiendaClassDiagram();
    const after = { ...devolucionFlowchart(), title: 'Otra – versión' };
    const result = applyOps(before, [{ op: 'replaceDocument', document: after }]);
    expect(result.ok).toBe(true);
    expect(result.doc).toEqual(after);
    expect(applyOps(result.doc, result.inverseOps).doc).toEqual(before);
  });

  it('replaceDocument rejects an invalid document and says why', () => {
    const result = applyOps(tiendaClassDiagram(), [
      { op: 'replaceDocument', document: { ...tiendaClassDiagram(), type: 'clase' } },
    ]);
    expect(result.ok).toBe(false);
    expect(result.issues[0]!.message).toMatch(/replaceDocument.*not valid.*type/);
    const dangling = tiendaClassDiagram();
    dangling.relations[0]!.to = 'nadie';
    expect(applyOps(tiendaClassDiagram(), [{ op: 'replaceDocument', document: dangling }]).ok).toBe(
      false,
    );
  });

  it('accepts new errors when asked, so undo can return to a broken state', () => {
    const ops = [
      {
        op: 'addRelation',
        relation: { id: 'r', kind: 'association', from: 'pedido', to: 'pagoo' },
      },
    ];
    const result = applyOps(tiendaClassDiagram(), ops, { allowNewErrors: true });
    expect(result.ok).toBe(true);
    expect(result.issues.some((i) => i.code === 'unknown-reference')).toBe(true);
    expect(applyOps(result.doc, result.inverseOps).doc).toEqual(tiendaClassDiagram());
  });

  it('validates new elements against the diagram type and names them by id', () => {
    const result = applyOps(devolucionFlowchart(), [
      { op: 'addElement', element: { id: 'pago', kind: 'class', name: 'Pago' } },
    ]);
    expect(result.ok).toBe(false);
    expect(result.issues[0]!.message).toContain("('pago')");
    expect(result.issues[0]!.message).toContain('flowchart');
  });

  it('judges the final result, so order inside a batch is free', () => {
    const result = applyOps(tiendaClassDiagram(), [
      { op: 'addRelation', relation: { id: 'r', kind: 'association', from: 'pedido', to: 'pago' } },
      { op: 'addElement', element: pago },
    ]);
    expect(result.ok).toBe(true);
  });

  it("doesn't block edits on a document that already has an unrelated error", () => {
    const broken = tiendaClassDiagram();
    broken.relations[0]!.to = 'nada';
    const result = applyOps(broken, [
      { op: 'updateElement', id: 'pedido', changes: { name: 'Orden' } },
    ]);
    expect(result.ok).toBe(true);
    expect(result.issues.map((i) => i.code)).toEqual(['unknown-reference']);
  });

  it('refuses id changes outside renameElement and fixed document fields', () => {
    const doc = tiendaClassDiagram();
    expect(
      applyOps(doc, [{ op: 'updateElement', id: 'pedido', changes: { id: 'orden' } }]).issues[0]!
        .fix,
    ).toContain('renameElement');
    expect(applyOps(doc, [{ op: 'setMeta', changes: { type: 'flowchart' } }]).ok).toBe(false);
    expect(applyOps(doc, [{ op: 'setLayout', changes: { pinned: {} } }]).issues[0]!.fix).toContain(
      'pin',
    );
    expect(applyOps(doc, [{ op: 'renameElement', id: 'pedido', newId: 'cliente' }]).ok).toBe(false);
  });

  it('reports malformed operations with a suggestion', () => {
    const result = applyOps(tiendaClassDiagram(), [{ op: 'addElemnt', element: pago }]);
    expect(result.ok).toBe(false);
    expect(result.issues[0]!.message).toContain("Did you mean 'addElement'?");
    expect(applyOps(tiendaClassDiagram(), { op: 'addElement' }).issues[0]!.fix).toContain('[ ]');
    expect(
      applyOps(tiendaClassDiagram(), [{ op: 'pin', id: 'pedido', x: 'a', y: 1 }]).issues[0]!.path,
    ).toBe('ops[0].x');
  });

  it('accepts operations parsed from JSON', () => {
    const ops: unknown = JSON.parse(
      '[{"op":"addElement","element":{"id":"refund","kind":"class","name":"Refund"}}]',
    );
    expect(applyOps(tiendaClassDiagram(), ops).ok).toBe(true);
  });

  it('lists every operation name', () => {
    expect(OPERATION_NAMES).toHaveLength(16);
    expect(OPERATION_NAMES).toContain('renameElement');
  });
});
