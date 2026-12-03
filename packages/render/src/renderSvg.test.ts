import { readFileSync } from 'node:fs';
import { readDiagram, type DiagramDocument, type Point } from '@diagram/core';
import { layoutGraph, type LayoutResult, type Rect } from '@diagram/layout';
import { describe, expect, it } from 'vitest';
import { elementGeometry, measureDocument } from './geometry.js';
import { renderDiagram, renderSvg } from './renderSvg.js';
import { measureText } from './text.js';
import { darkTheme, lightTheme } from './theme.js';

function example(name: string): DiagramDocument {
  const text = readFileSync(new URL(`../../../examples/${name}`, import.meta.url), 'utf8');
  return readDiagram(text).doc!;
}

async function laidOut(doc: DiagramDocument): Promise<LayoutResult> {
  return layoutGraph(doc, measureDocument(doc, lightTheme));
}

const EXAMPLES = ['flowchart-devolucion.diagram.yaml', 'class-tienda-pedidos.diagram.yaml'];

/** Does the segment a–b pass through the inside of `rect`? (Liang–Barsky clipping.) */
function segmentCrossesRect(a: Point, b: Point, rect: Rect): boolean {
  const inset = 1; // touching an edge is fine
  const [x0, y0, x1, y1] = [
    rect.x + inset,
    rect.y + inset,
    rect.x + rect.width - inset,
    rect.y + rect.height - inset,
  ];
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [p, q] of [
    [-dx, a.x - x0],
    [dx, x1 - a.x],
    [-dy, a.y - y0],
    [dy, y1 - a.y],
  ] as const) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
      if (t0 > t1) return false;
    }
  }
  return true;
}

describe.each(EXAMPLES)('renderSvg: %s', (file) => {
  it('is a standalone SVG with every element and relation addressable by id', async () => {
    const doc = example(file);
    const svg = renderSvg(doc, await laidOut(doc), { legend: true });
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
    for (const element of doc.elements) expect(svg).toContain(`data-id="${element.id}"`);
    for (const relation of doc.relations) expect(svg).toContain(`data-id="${relation.id}"`);
    expect(svg).toContain(`<title id="ds-title">${doc.title}</title>`);
    expect(svg).toContain('class="ds-legend"');
  });

  it('keeps Spanish text as UTF-8 characters', async () => {
    const doc = example(file);
    const svg = renderSvg(doc, await laidOut(doc));
    for (const element of doc.elements) expect(svg).toContain(`>${element.name}</text>`);
  });

  it('never clips a name: every box is wider than its text', async () => {
    const doc = example(file);
    const layout = await laidOut(doc);
    for (const element of doc.elements) {
      const node = layout.nodes[element.id]!;
      const geometry = elementGeometry(doc.type, element, lightTheme);
      const lines = geometry.kind === 'class' ? [geometry.name] : geometry.lines;
      const weight = geometry.kind === 'class' ? 'bold' : 'regular';
      const size = geometry.kind === 'class' ? geometry.nameSize : geometry.fontSize;
      for (const line of lines) {
        expect(measureText(line, { size, weight })).toBeLessThan(node.width - 16);
      }
      if (geometry.kind === 'class') {
        for (const member of geometry.sections.flatMap((s) => s.lines)) {
          expect(measureText(member, { size: geometry.memberSize })).toBeLessThanOrEqual(
            node.width - 2 * geometry.padding,
          );
        }
      }
    }
  });

  it('places line labels where no line passes through them', async () => {
    const doc = example(file);
    const layout = await laidOut(doc);
    const segments = Object.values(layout.edges).flatMap((edge) =>
      edge.points.slice(1).map((p, i) => [edge.points[i]!, p] as const),
    );
    for (const edge of Object.values(layout.edges)) {
      for (const label of edge.labels) {
        for (const [a, b] of segments) expect(segmentCrossesRect(a, b, label)).toBe(false);
      }
    }
  });

  it('gives the same SVG every time', async () => {
    const doc = example(file);
    expect(await renderDiagram(doc)).toBe(await renderDiagram(structuredClone(doc)));
  });
});

describe('renderSvg details', () => {
  const tiny: DiagramDocument = {
    version: 1,
    id: 'mini',
    type: 'class',
    title: 'Mini <tienda> & "pedidos"',
    description: 'Una prueba',
    elements: [
      { id: 'pedido', kind: 'class', name: 'Pedido', attributes: ['+items: List<Item>'] },
      { id: 'item', kind: 'class', name: 'Item' },
      { id: 'pagable', kind: 'interface', name: 'Pagable' },
    ],
    relations: [
      {
        id: 'contiene',
        kind: 'composition',
        from: 'pedido',
        to: 'item',
        label: 'contiene',
        multiplicity: { from: '1', to: '1..*' },
      },
      { id: 'paga', kind: 'realization', from: 'pedido', to: 'pagable' },
    ],
  };

  it('escapes markup in titles and labels', async () => {
    const svg = await renderDiagram(tiny);
    expect(svg).toContain('Mini &lt;tienda&gt; &amp; &quot;pedidos&quot;');
    expect(svg).toContain('+items: List&lt;Item&gt;');
    expect(svg).not.toContain('List<Item>');
  });

  it('draws UML line ends and multiplicities', async () => {
    const svg = await renderDiagram(tiny);
    expect(svg).toContain('marker-start="url(#ds-light-filled-diamond-start)"');
    expect(svg).toContain('marker-end="url(#ds-light-hollow-triangle)"');
    expect(svg).toContain('stroke-dasharray="6 4"');
    expect(svg).toMatch(/data-position="tail">.*?>1<\/text>/s);
    expect(svg).toMatch(/data-position="head">.*?>1\.\.\*<\/text>/s);
    expect(svg).toContain('>«interface»</text>');
  });

  it('follows the legend option, then the file, then defaults to off', async () => {
    expect(await renderDiagram(tiny)).not.toContain('ds-legend');
    expect(await renderDiagram(tiny, { legend: true })).toContain('ds-legend');
    const withStyle = { ...tiny, style: { legend: true } };
    expect(await renderDiagram(withStyle)).toContain('ds-legend');
    expect(await renderDiagram(withStyle, { legend: false })).not.toContain('ds-legend');
  });

  it('uses the requested theme, or the file theme', async () => {
    const dark = await renderDiagram(tiny, { theme: 'dark' });
    expect(dark).toContain('data-theme="dark"');
    expect(dark).toContain(`fill="${darkTheme.colors.background}"`);
    expect(dark).toContain('url(#ds-dark-');
    expect(await renderDiagram({ ...tiny, style: { theme: 'dark' } })).toContain(
      'data-theme="dark"',
    );
  });

  it('can leave the title out', async () => {
    expect(await renderDiagram(tiny)).toContain('class="ds-text ds-title"');
    expect(await renderDiagram(tiny, { title: false })).not.toContain('class="ds-text ds-title"');
  });

  it('carries the description and theme variables', async () => {
    const svg = await renderDiagram(tiny);
    expect(svg).toContain('<desc>Una prueba</desc>');
    expect(svg).toContain('@supports (color: var(--ds-x))');
  });

  it('renders an empty diagram as just its title', async () => {
    const svg = await renderDiagram({ ...tiny, elements: [], relations: [] }, { legend: true });
    expect(svg).toContain('class="ds-text ds-title"');
    expect(svg).not.toContain('data-id=');
    expect(svg).not.toContain('ds-legend');
  });
});

describe('sequence diagrams', () => {
  it('draws lifelines, activation bars, fragments and footers, with unique ids', async () => {
    const svg = await renderDiagram(example('sequence-pago-rechazado.diagram.yaml'));
    expect(svg.match(/class="ds-lifeline/g)).toHaveLength(5);
    expect(svg).toContain('class="ds-activation"');
    expect(svg).toContain('data-id="resultado-pago" data-kind="alt"');
    expect(svg).toContain('>[fondos insuficientes]</text>');
    expect(svg.match(/data-footer-for=/g)).toHaveLength(5);
    // Each participant's id appears once: the header; the footer is marked differently.
    expect(svg.match(/data-id="banco"/g)).toHaveLength(1);
    expect(svg).toContain('>¡Pago rechazado! Prueba otra tarjeta</text>');
  });
});

describe('structure diagrams', () => {
  it('underlines object names and shows only their slots', async () => {
    const svg = await renderDiagram(example('object-pedido.diagram.yaml'));
    expect(svg).toContain('text-decoration="underline"');
    expect(svg).toContain('>pedido1042 : Pedido</text>');
    // Header plus one compartment: a single separator line per object.
    const ana = svg.slice(
      svg.indexOf('data-id="ana"'),
      svg.indexOf('</g>', svg.indexOf('data-id="ana"')),
    );
    expect(ana.match(/ds-separator/g)).toHaveLength(1);
  });

  it('draws packages as folders and nodes in 3D, with technology on lines', async () => {
    const packages = await renderDiagram(example('package-tienda.diagram.yaml'));
    expect(packages).toContain('>«import»</text>');
    const deployment = await renderDiagram(example('deployment-tienda.diagram.yaml'));
    expect(deployment).toContain('>[HTTPS]</text>');
    expect(deployment).toContain('>«executionEnvironment»</text>');
  });
});

describe('ER and C4', () => {
  it("draws crow's feet from each relationship's cardinality", async () => {
    const svg = await renderDiagram(example('er-tienda.diagram.yaml'));
    expect(svg).toContain('marker-start="url(#ds-light-er-one-start)"');
    expect(svg).toContain('marker-end="url(#ds-light-er-zero-many)"');
    expect(svg).toContain('marker-end="url(#ds-light-er-one-many)"');
    expect(svg).toContain('marker-start="url(#ds-light-er-zero-one-start)"');
  });

  it('draws one C4 zoom level at a time', async () => {
    const doc = example('c4-tienda.diagram.yaml');
    const top = await renderDiagram(doc);
    expect(top).toContain('>[Software System]</text>');
    expect(top).not.toContain('data-id="api"');
    const containers = await renderDiagram(doc, { view: 'tienda' });
    expect(containers).toContain('>[Container: Node.js]</text>');
    expect(containers).toContain('data-kind="boundary"');
    const components = await renderDiagram(doc, { view: 'api' });
    expect(components).toContain('>[Component: Express]</text>');
  });
});
