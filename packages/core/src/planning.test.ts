import { describe, expect, it } from 'vitest';
import type { DiagramDocument } from './schema.js';
import { validateDiagram } from './validate.js';

const timeline = (elements: unknown[]): DiagramDocument =>
  ({
    version: 1,
    id: 't',
    type: 'timeline',
    title: 'T',
    elements,
    relations: [],
  }) as DiagramDocument;

describe('timeline rules', () => {
  it('needs dates in the right order', () => {
    expect(
      validateDiagram(
        timeline([{ id: 'a', kind: 'task', name: 'A', start: '2027-01-01', end: '2027-01-05' }]),
      ),
    ).toEqual([]);
    const issues = validateDiagram(
      timeline([
        { id: 'a', kind: 'task', name: 'A', start: '2027-01-05', end: '2027-01-01' },
        { id: 'b', kind: 'task', name: 'B', start: '2027-01-05' },
        { id: 'c', kind: 'milestone', name: 'C' },
      ]),
    );
    expect(issues.map((i) => i.path)).toEqual([
      'elements[0].end',
      'elements[1].end',
      'elements[2].start',
    ]);
  });

  it('refuses dates that are not dates', () => {
    const [issue] = validateDiagram(
      timeline([{ id: 'a', kind: 'milestone', name: 'A', start: '03/12/2027' }]),
    );
    expect(issue!.message).toContain('2026-12-03');
  });
});

describe('mind map rules', () => {
  const map = (elements: unknown[]): DiagramDocument =>
    ({
      version: 1,
      id: 'm',
      type: 'mindmap',
      title: 'M',
      elements,
      relations: [],
    }) as DiagramDocument;

  it('accepts an empty map and a proper tree', () => {
    expect(validateDiagram(map([]))).toEqual([]);
    expect(
      validateDiagram(
        map([
          { id: 'centro', kind: 'root', name: 'Centro' },
          { id: 'idea', kind: 'topic', name: 'Idea', parent: 'centro' },
        ]),
      ),
    ).toEqual([]);
  });

  it('wants one root and every topic attached', () => {
    const issues = validateDiagram(
      map([
        { id: 'a', kind: 'root', name: 'A' },
        { id: 'b', kind: 'root', name: 'B' },
        { id: 'suelta', kind: 'topic', name: 'Suelta' },
      ]),
    );
    expect(issues.map((i) => i.code)).toEqual(['invalid-tree', 'invalid-tree']);
    expect(issues[1]!.fix).toContain("'a'");
  });
});
