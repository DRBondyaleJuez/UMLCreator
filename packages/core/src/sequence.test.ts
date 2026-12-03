import { describe, expect, it } from 'vitest';
import { applyOps } from './ops.js';
import type { DiagramDocument, SequenceDocument } from './schema.js';
import { validateDiagram } from './validate.js';

function checkout(): SequenceDocument {
  return {
    version: 1,
    id: 'checkout',
    type: 'sequence',
    title: 'Checkout',
    elements: [
      { id: 'web', kind: 'participant', name: 'Web' },
      { id: 'api', kind: 'participant', name: 'API' },
    ],
    relations: [
      { id: 'm1', kind: 'sync', from: 'web', to: 'api', label: 'POST /checkout' },
      { id: 'm2', kind: 'reply', from: 'api', to: 'web', label: '201' },
      { id: 'm3', kind: 'reply', from: 'api', to: 'web', label: '402' },
      { id: 'm4', kind: 'async', from: 'web', to: 'api', label: 'log' },
    ],
    fragments: [
      { id: 'resultado', kind: 'alt', label: '[ok]', from: 'm2', to: 'm3', else: [{ at: 'm3' }] },
    ],
  };
}

describe('sequence fragments', () => {
  it('accepts a valid fragment', () => {
    expect(validateDiagram(checkout())).toEqual([]);
  });

  it('reports unknown messages with a suggestion', () => {
    const doc = checkout();
    doc.fragments![0]!.to = 'm33';
    const [issue] = validateDiagram(doc);
    expect(issue).toMatchObject({ code: 'unknown-reference', path: 'fragments[0].to' });
    expect(issue!.message).toContain("Did you mean 'm3'?");
  });

  it('wants ranges in order and sections inside them', () => {
    const doc = checkout();
    doc.fragments![0] = { id: 'f', kind: 'loop', from: 'm3', to: 'm2' };
    expect(validateDiagram(doc)[0]).toMatchObject({ code: 'invalid-fragment' });
    const doc2 = checkout();
    doc2.fragments![0]!.else = [{ at: 'm4' }];
    expect(validateDiagram(doc2)[0]).toMatchObject({
      code: 'invalid-fragment',
      path: 'fragments[0].else[0].at',
    });
  });

  it('allows nested fragments but not crossing ones', () => {
    const nested = checkout();
    nested.fragments!.push({ id: 'todo', kind: 'opt', from: 'm1', to: 'm4' });
    expect(validateDiagram(nested)).toEqual([]);
    const crossing = checkout();
    crossing.fragments!.push({ id: 'cruza', kind: 'loop', from: 'm3', to: 'm4' });
    expect(validateDiagram(crossing).map((i) => i.message)).toContainEqual(
      expect.stringContaining('overlap'),
    );
  });

  it('shares the id space with elements and relations', () => {
    const doc = checkout();
    doc.fragments![0]!.id = 'm1';
    expect(validateDiagram(doc)[0]).toMatchObject({ code: 'duplicate-id' });
  });
});

describe('sequence operations', () => {
  it('moves a message, and moves it back on undo', () => {
    const before = checkout();
    const result = applyOps(before, [{ op: 'moveRelation', id: 'm4', index: 0 }]);
    expect(result.doc.relations.map((r) => r.id)).toEqual(['m4', 'm1', 'm2', 'm3']);
    expect(applyOps(result.doc, result.inverseOps).doc).toEqual(before);
  });

  it('moves a participant', () => {
    const result = applyOps(checkout(), [{ op: 'moveElement', id: 'api', index: 0 }]);
    expect(result.doc.elements.map((e) => e.id)).toEqual(['api', 'web']);
  });

  it('adds, updates and removes fragments, each undoable', () => {
    const before = checkout();
    const added = applyOps(before, [
      {
        op: 'addFragment',
        fragment: { id: 'reintento', kind: 'loop', label: '[3 veces]', from: 'm1', to: 'm1' },
      },
      { op: 'updateFragment', id: 'resultado', changes: { label: '[pago ok]' } },
    ]);
    expect(added.ok).toBe(true);
    const doc = added.doc as SequenceDocument;
    expect(doc.fragments!.map((f) => f.id)).toEqual(['resultado', 'reintento']);
    expect(doc.fragments![0]!.label).toBe('[pago ok]');
    expect(applyOps(added.doc, added.inverseOps).doc).toEqual(before);

    const removed = applyOps(before, [{ op: 'removeFragment', id: 'resultado' }]);
    expect((removed.doc as SequenceDocument).fragments).toBeUndefined();
  });

  it('removing a message removes fragments that point at it, and undo restores both', () => {
    const before = checkout();
    const result = applyOps(before, [{ op: 'removeRelation', id: 'm3' }]);
    expect(result.ok).toBe(true);
    expect((result.doc as SequenceDocument).fragments).toBeUndefined();
    expect(applyOps(result.doc, result.inverseOps).doc).toEqual(before);
  });

  it('refuses fragments in other diagram types', () => {
    const flow = {
      version: 1,
      id: 'f',
      type: 'flowchart',
      title: 'F',
      elements: [],
      relations: [],
    } as DiagramDocument;
    const result = applyOps(flow, [
      { op: 'addFragment', fragment: { id: 'x', kind: 'alt', from: 'a', to: 'b' } },
    ]);
    expect(result.ok).toBe(false);
    expect(result.issues[0]!.message).toContain('only for sequence diagrams');
  });
});
