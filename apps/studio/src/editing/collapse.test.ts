import { readFileSync } from 'node:fs';
import { readDiagram } from '@diagram/core';
import { describe, expect, it } from 'vitest';
import { collapseView } from './collapse.js';

const doc = readDiagram(
  readFileSync(
    new URL('../../../../examples/component-tienda.diagram.yaml', import.meta.url),
    'utf8',
  ),
).doc!;

describe('collapseView', () => {
  it('shows everything when nothing is collapsed', () => {
    expect(collapseView(doc, new Set()).doc).toBe(doc);
  });

  it('hides what a collapsed group contains and ends its lines at the group', () => {
    const { doc: view, hiddenCount } = collapseView(doc, new Set(['backend']));
    expect(view.elements.map((e) => e.id)).not.toContain('gateway');
    expect(view.elements.map((e) => e.id)).toContain('backend');
    expect(hiddenCount.get('backend')).toBe(5);
    // web → gateway is now web → backend; gateway → pagos is inside the group and disappears.
    expect(view.relations.find((r) => r.id === 'web-gateway')).toMatchObject({
      from: 'web',
      to: 'backend',
    });
    expect(view.relations.find((r) => r.id === 'gateway-pagos')).toBeUndefined();
    // Three services → base de datos become one line backend → base de datos.
    expect(view.relations.filter((r) => r.to === 'base-de-datos')).toHaveLength(1);
  });

  it('ignores ids that are not containers', () => {
    expect(collapseView(doc, new Set(['gateway'])).doc).toBe(doc);
  });
});
