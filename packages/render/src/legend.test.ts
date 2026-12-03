import { DIAGRAM_TYPES, type DiagramDocument } from '@diagram/core';
import { describe, expect, it } from 'vitest';
import { legendEntries, measureLegend, renderLegend } from './legend.js';
import { markerDefs, svgStyles } from './svg.js';
import { measureText } from './text.js';
import { darkTheme, lightTheme } from './theme.js';
import { ELEMENT_VISUALS, RELATION_VISUALS, elementVisual, relationVisual } from './visual.js';

const tienda: DiagramDocument = {
  version: 1,
  id: 'tienda',
  type: 'class',
  title: 'Tienda',
  elements: [
    { id: 'pedido', kind: 'class', name: 'Pedido' },
    { id: 'item-pedido', kind: 'class', name: 'ItemPedido' },
    { id: 'pagable', kind: 'interface', name: 'Pagable' },
  ],
  relations: [
    { id: 'contiene', kind: 'composition', from: 'pedido', to: 'item-pedido' },
    { id: 'paga', kind: 'realization', from: 'pedido', to: 'pagable' },
  ],
};

describe('visual language', () => {
  it('covers every element and relation kind of every diagram type', () => {
    for (const [type, info] of Object.entries(DIAGRAM_TYPES)) {
      // C4 views add a 'boundary' visual that files never use.
      const drawn = Object.keys(ELEMENT_VISUALS[info.type]).filter((k) => k !== 'boundary');
      expect(drawn.sort()).toEqual([...info.elementKinds].sort());
      expect(Object.keys(RELATION_VISUALS[info.type]).sort()).toEqual(
        [...info.relationKinds].sort(),
      );
      expect(type).toBe(info.type);
    }
  });

  it('follows UML notation', () => {
    expect(elementVisual('flowchart', 'decision').shape).toBe('diamond');
    expect(elementVisual('flowchart', 'io').shape).toBe('parallelogram');
    expect(elementVisual('class', 'interface').impliedStereotype).toBe('interface');
    expect(elementVisual('class', 'abstract').italicName).toBe(true);
    expect(relationVisual('class', 'composition').startMarker).toBe('filled-diamond');
    expect(relationVisual('class', 'aggregation').startMarker).toBe('hollow-diamond');
    expect(relationVisual('class', 'inheritance').endMarker).toBe('hollow-triangle');
    expect(relationVisual('class', 'realization')).toMatchObject({
      dashed: true,
      endMarker: 'hollow-triangle',
    });
    expect(relationVisual('class', 'dependency')).toMatchObject({
      dashed: true,
      endMarker: 'open-arrow',
    });
  });

  it('draws element kinds of one type differently (shape or colour)', () => {
    // UML draws these pairs identically on purpose; their names tell them apart.
    const twins = new Set(['decision|merge', 'fork|join']);
    for (const visuals of Object.values(ELEMENT_VISUALS)) {
      const entries = Object.entries(visuals);
      for (const [i, [kindA, a]] of entries.entries()) {
        for (const [kindB, b] of entries.slice(i + 1)) {
          if (twins.has(`${kindA}|${kindB}`)) continue;
          expect(`${a.shape}/${a.color}`, `${kindA} vs ${kindB}`).not.toBe(`${b.shape}/${b.color}`);
        }
      }
    }
  });

  it('throws a clear error for an unknown kind', () => {
    expect(() => elementVisual('class', 'actor')).toThrow(/actor/);
  });
});

describe('legendEntries', () => {
  it('lists only the kinds used, elements first, in schema order', () => {
    expect(legendEntries(tienda)).toEqual([
      { group: 'element', kind: 'class', label: 'Class' },
      { group: 'element', kind: 'interface', label: 'Interface' },
      { group: 'relation', kind: 'composition', label: 'Composition' },
      { group: 'relation', kind: 'realization', label: 'Realization' },
    ]);
  });

  it('is empty for an empty diagram', () => {
    expect(legendEntries({ ...tienda, elements: [], relations: [] })).toEqual([]);
  });
});

describe('renderLegend', () => {
  it('draws one row per entry with matching shapes and markers', () => {
    const legend = renderLegend('class', legendEntries(tienda), lightTheme, 10, 20);
    expect(legend.svg).toContain('transform="translate(10 20)"');
    expect(legend.svg).toContain('>Legend</text>');
    expect(legend.svg).toContain('>Composition</text>');
    expect(legend.svg).toContain('marker-start="url(#ds-light-filled-diamond-start)"');
    expect(legend.svg).toContain('marker-end="url(#ds-light-hollow-triangle)"');
    expect(legend.svg).toContain('stroke-dasharray="6 4"');
    expect(legend.svg).toContain('class="ds-cat-4"'); // interface colour family
    expect(legend.svg.match(/<text /g)).toHaveLength(5);
  });

  it('is wide enough for its longest label', () => {
    const entries = legendEntries({
      ...tienda,
      type: 'flowchart',
      elements: [{ id: 'f', kind: 'io', name: 'Formulario' }],
      relations: [],
    } as DiagramDocument);
    const { width } = measureLegend(entries, lightTheme);
    expect(width).toBeGreaterThan(measureText('Input / output', { size: 12 }) + 36);
  });

  it('draws nothing when there is nothing to explain', () => {
    expect(renderLegend('class', [], lightTheme)).toEqual({ svg: '', width: 0, height: 0 });
  });

  it('uses the theme colours', () => {
    const dark = renderLegend('class', legendEntries(tienda), darkTheme).svg;
    expect(dark).toContain(darkTheme.colors.surface);
    expect(dark).not.toContain(lightTheme.colors.surface);
  });
});

describe('shared SVG pieces', () => {
  it('defines a start and an end version of every marker, ids scoped by theme', () => {
    const defs = markerDefs(lightTheme);
    expect(defs.match(/<marker /g)).toHaveLength(18);
    expect(defs).toContain('id="ds-light-arrow"');
    expect(defs).toContain('id="ds-light-filled-diamond-start"');
    expect(defs).not.toContain('auto-start-reverse');
    expect(markerDefs(darkTheme)).toContain('id="ds-dark-arrow"');
  });

  it('maps classes to CSS variables with literal fallbacks', () => {
    const style = svgStyles(lightTheme);
    expect(style).toContain('.ds-cat-1 .ds-shape{fill:var(--ds-cat-1-fill, #dbeafe)');
    expect(style).toContain('.ds-muted{fill:var(--ds-color-text-muted, #475569)}');
  });
});
