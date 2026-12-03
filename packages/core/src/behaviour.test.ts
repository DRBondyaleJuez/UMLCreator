import { describe, expect, it } from 'vitest';
import type { DiagramDocument, DiagramElement, DiagramRelation } from './schema.js';
import { validateDiagram } from './validate.js';

function activity(extra: Partial<DiagramDocument> = {}): DiagramDocument {
  return {
    version: 1,
    id: 'a',
    type: 'activity',
    title: 'A',
    elements: [
      { id: 'carril', kind: 'lane', name: 'Cliente' },
      { id: 'inicio', kind: 'initial', name: 'Inicio', parent: 'carril' },
      { id: 'pedir', kind: 'action', name: 'Pedir', parent: 'carril' },
      { id: 'fin', kind: 'final', name: 'Fin' },
    ],
    relations: [
      { id: 'f1', kind: 'flow', from: 'inicio', to: 'pedir' },
      { id: 'f2', kind: 'flow', from: 'pedir', to: 'fin' },
    ],
    ...extra,
  } as DiagramDocument;
}

describe('activity rules', () => {
  it('accepts a valid workflow', () => {
    expect(validateDiagram(activity())).toEqual([]);
  });

  it('keeps flows out of the start and away from the end, and off lanes', () => {
    const doc = activity();
    (doc.relations as DiagramRelation[]).push(
      { id: 'mal-1', kind: 'flow', from: 'pedir', to: 'inicio' },
      { id: 'mal-2', kind: 'flow', from: 'fin', to: 'pedir' },
      { id: 'mal-3', kind: 'flow', from: 'pedir', to: 'carril' },
    );
    expect(validateDiagram(doc).map((i) => `${i.code} ${i.path}`)).toEqual([
      'invalid-connection relations[2].kind',
      'invalid-connection relations[3].kind',
      'invalid-connection relations[4].to',
    ]);
  });

  it('does not nest lanes', () => {
    const doc = activity();
    (doc.elements as DiagramElement[]).push({
      id: 'otro',
      kind: 'lane',
      name: 'Otro',
      parent: 'carril',
    });
    expect(validateDiagram(doc)[0]!.message).toContain('side by side');
  });
});

describe('state machine rules', () => {
  const machine = (): DiagramDocument => ({
    version: 1,
    id: 's',
    type: 'state',
    title: 'S',
    elements: [
      { id: 'inicio', kind: 'initial', name: 'Inicio' },
      { id: 'activo', kind: 'composite', name: 'Activo' },
      { id: 'esperando', kind: 'state', name: 'Esperando', parent: 'activo' },
      { id: 'fin', kind: 'final', name: 'Fin' },
    ],
    relations: [
      { id: 't1', kind: 'transition', from: 'inicio', to: 'activo' },
      { id: 't2', kind: 'transition', from: 'activo', to: 'fin', label: 'apagar' },
    ],
  });

  it('lets transitions enter and leave composite states', () => {
    expect(validateDiagram(machine())).toEqual([]);
  });

  it('refuses a transition into the initial state', () => {
    const doc = machine();
    (doc.relations as DiagramRelation[]).push({
      id: 't3',
      kind: 'transition',
      from: 'esperando',
      to: 'inicio',
    });
    expect(validateDiagram(doc)[0]).toMatchObject({ code: 'invalid-connection' });
  });
});
