import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyOps } from './ops.js';
import type { DiagramDocument } from './schema.js';
import { stepFromSelection, stepStates } from './steps.js';
import { readDiagram } from './yaml.js';

const example = (name: string) =>
  readDiagram(
    readFileSync(new URL(`../../../examples/${name}.diagram.yaml`, import.meta.url), 'utf8'),
  ).doc!;

const sorted = (ids: Set<string>) => [...ids].sort();

describe('stepStates', () => {
  it('plays the class example as a three-step story', () => {
    const states = stepStates(example('class-tienda-pedidos'));
    expect(states).toHaveLength(3);
    expect(sorted(states[0]!.visible)).toEqual(['cliente']);
    expect(states[0]!.note).toBe('Todo empieza con un Cliente.');
    expect(sorted(states[1]!.entering)).toEqual(['cliente-realiza-pedido', 'pedido']);
    expect(states[2]!.visible.size).toBe(7);
    // Highlighting a relation keeps the classes at its ends lit too.
    expect(sorted(states[2]!.highlighted)).toEqual([
      'item-pedido',
      'pedido',
      'pedido-contiene-items',
    ]);
    // Nothing is highlighted in the first two steps, so nothing dims there.
    expect(states[1]!.highlighted.size).toBe(0);
  });

  it('draws a relation once both ends are visible, without listing it', () => {
    const doc = {
      version: 1,
      id: 'x',
      type: 'flowchart',
      title: 'X',
      elements: [
        { id: 'a', kind: 'start', name: 'A' },
        { id: 'b', kind: 'end', name: 'B' },
      ],
      relations: [{ id: 'f1', kind: 'flow', from: 'a', to: 'b' }],
      steps: [{ show: ['a'] }, { show: ['b'] }, { hide: ['a'] }],
    } as DiagramDocument;
    const states = stepStates(doc);
    expect(sorted(states[0]!.visible)).toEqual(['a']);
    expect(sorted(states[1]!.visible)).toEqual(['a', 'b', 'f1']);
    expect(sorted(states[1]!.entering)).toEqual(['b', 'f1']);
    // Hiding an end hides the relation with it.
    expect(sorted(states[2]!.visible)).toEqual(['b']);
  });

  it('hides elements inside a container until the container appears', () => {
    const doc = example('usecase-tienda');
    const withSteps = { ...doc, steps: [{ show: ['cliente'] }, { show: ['tienda'] }] };
    const inside = doc.elements.find((e) => (e as { parent?: string }).parent === 'tienda')!;
    const [first, second] = stepStates(withSteps);
    expect(first!.visible.has(inside.id)).toBe(false);
    expect(second!.visible.has(inside.id)).toBe(true);
  });

  it('has no states for a diagram without steps', () => {
    expect(stepStates(example('flowchart-devolucion'))).toEqual([]);
  });
});

describe('stepFromSelection', () => {
  it('shows what is new and highlights what is already there', () => {
    const doc = example('class-tienda-pedidos');
    expect(stepFromSelection(doc, ['cliente', 'pedido'], 0)).toEqual({
      show: ['pedido'],
      highlight: ['cliente'],
    });
    expect(stepFromSelection(doc, ['producto'], 2)).toEqual({ highlight: ['producto'] });
  });

  it('records a story from scratch: each selection becomes what its step shows', () => {
    const doc = example('flowchart-devolucion');
    expect(stepFromSelection(doc, ['solicitar'], -1)).toEqual({ show: ['solicitar'] });
    const one = { ...doc, steps: [{ show: ['solicitar'] }] };
    expect(stepFromSelection(one, ['dentro-plazo', 'solicitar'], 0)).toEqual({
      show: ['dentro-plazo'],
      highlight: ['solicitar'],
    });
  });
});

describe('moveStep', () => {
  it('reorders steps and undoes cleanly', () => {
    const doc = example('class-tienda-pedidos');
    const moved = applyOps(doc, [{ op: 'moveStep', index: 2, to: 0 }]);
    expect(moved.ok).toBe(true);
    expect(moved.doc.steps![0]!.highlight).toEqual(['pedido-contiene-items']);
    expect(moved.doc.steps![1]!.note).toBe('Todo empieza con un Cliente.');
    expect(applyOps(moved.doc, moved.inverseOps).doc).toEqual(doc);
  });

  it('explains a step that does not exist', () => {
    const result = applyOps(example('class-tienda-pedidos'), [{ op: 'moveStep', index: 7, to: 0 }]);
    expect(result.ok).toBe(false);
    expect(result.issues[0]!.message).toContain('there is no step 7');
  });
});
