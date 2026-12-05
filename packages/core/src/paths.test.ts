import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyOps } from './ops.js';
import { shortestPath } from './paths.js';
import type { DiagramDocument } from './schema.js';
import { stepStates } from './steps.js';
import { validateDiagram } from './validate.js';
import { readDiagram } from './yaml.js';

const example = (name: string) =>
  readDiagram(
    readFileSync(new URL(`../../../examples/${name}.diagram.yaml`, import.meta.url), 'utf8'),
  ).doc!;

const classes = example('class-tienda-pedidos');

describe('shortestPath', () => {
  it('follows the relations between two elements', () => {
    expect(shortestPath(classes, 'cliente', 'producto')).toEqual({
      elements: ['cliente', 'pedido', 'item-pedido', 'producto'],
      relations: [
        { id: 'cliente-realiza-pedido', forward: true },
        { id: 'pedido-contiene-items', forward: true },
        { id: 'item-incluye-producto', forward: true },
      ],
    });
  });

  it('walks a relation against its arrow when that is the only way', () => {
    const path = shortestPath(classes, 'producto', 'pedido')!;
    expect(path.elements).toEqual(['producto', 'item-pedido', 'pedido']);
    expect(path.relations.every((r) => !r.forward)).toBe(true);
  });

  it('prefers the arrows among equally short paths, and is deterministic', () => {
    const doc = example('flowchart-devolucion');
    const first = shortestPath(doc, 'solicitar', 'notificar');
    expect(first).toEqual(shortestPath(doc, 'solicitar', 'notificar'));
    expect(first!.relations.every((r) => r.forward)).toBe(true);
    expect(first!.elements[0]).toBe('solicitar');
    expect(first!.elements.at(-1)).toBe('notificar');
  });

  it('returns null for unknown or unconnected elements', () => {
    expect(shortestPath(classes, 'cliente', 'nadie')).toBeNull();
    const island = applyOps(classes, [
      { op: 'addElement', element: { id: 'isla', kind: 'class', name: 'Isla' } },
    ]).doc;
    expect(shortestPath(island, 'cliente', 'isla')).toBeNull();
  });
});

describe('step effects', () => {
  const withSteps = (steps: DiagramDocument['steps']) => ({ ...classes, steps }) as DiagramDocument;

  it('highlights a traced path and makes it flow from start to end', () => {
    const [state] = stepStates(withSteps([{ highlightPath: { from: 'producto', to: 'cliente' } }]));
    expect([...state!.highlighted].sort()).toEqual(
      [
        'cliente',
        'cliente-realiza-pedido',
        'item-incluye-producto',
        'item-pedido',
        'pedido',
        'pedido-contiene-items',
        'producto',
      ].sort(),
    );
    // The path runs against every arrow, so its dashes move backwards.
    expect(state!.flowing.get('pedido-contiene-items')).toEqual({
      direction: 'backward',
      speed: 'normal',
    });
  });

  it('flows and pulses what a step lists, with the relation’s own direction and speed', () => {
    const doc = applyOps(classes, [
      {
        op: 'updateRelation',
        id: 'cliente-realiza-pedido',
        changes: { animate: { flow: 'backward', speed: 'fast' } },
      },
    ]).doc;
    const [state] = stepStates({
      ...doc,
      steps: [{ flow: ['cliente-realiza-pedido'], pulse: ['pedido'] }],
    });
    expect(state!.flowing.get('cliente-realiza-pedido')).toEqual({
      direction: 'backward',
      speed: 'fast',
    });
    expect([...state!.pulsing]).toEqual(['pedido']);
  });

  it('reports wrong references in the new step fields', () => {
    const issues = validateDiagram(
      withSteps([
        { flow: ['pedido'], pulse: ['prodcto'], highlightPath: { from: 'cliente', to: 'x' } },
      ]),
    );
    const messages = issues.map((i) => `${i.path}: ${i.message}`);
    expect(messages).toEqual([
      "steps[0].flow[0]: step 1 flows 'pedido', which is an element; only relations (lines) can flow.",
      "steps[0].pulse[0]: step 1 pulses 'prodcto', which is not an element or relation in this diagram. Did you mean 'producto'?",
      "steps[0].highlightPath.to: step 1 traces a path to 'x', which is not an element in this diagram.",
    ]);
  });

  it('warns when a traced path connects nothing', () => {
    const doc = applyOps(classes, [
      { op: 'addElement', element: { id: 'isla', kind: 'class', name: 'Isla' } },
    ]).doc;
    const issues = validateDiagram({
      ...doc,
      steps: [{ highlightPath: { from: 'cliente', to: 'isla' } }],
    });
    expect(issues.map((i) => [i.severity, i.code])).toEqual([['warning', 'no-path']]);
  });

  it('keeps step references in sync when elements are renamed or removed', () => {
    const doc = withSteps([
      { pulse: ['producto'], highlightPath: { from: 'cliente', to: 'producto' } },
    ]);
    const renamed = applyOps(doc, [{ op: 'renameElement', id: 'producto', newId: 'articulo' }]);
    expect(renamed.doc.steps![0]).toEqual({
      highlightPath: { from: 'cliente', to: 'articulo' },
      pulse: ['articulo'],
    });
    const removed = applyOps(doc, [{ op: 'removeElement', id: 'producto' }]);
    expect(removed.ok).toBe(true);
    expect(removed.doc.steps![0]).toEqual({});
    // Undo restores the path and the pulse.
    expect(applyOps(removed.doc, removed.inverseOps).doc.steps).toEqual(doc.steps);
  });
});
