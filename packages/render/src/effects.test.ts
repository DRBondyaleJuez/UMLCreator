import { readFileSync } from 'node:fs';
import { applyOps, readDiagram } from '@diagram/core';
import { describe, expect, it } from 'vitest';
import { effectsCss, relationAnimateClasses } from './effects.js';
import { renderDiagram } from './renderSvg.js';
import { lightTheme } from './theme.js';

const doc = readDiagram(
  readFileSync(
    new URL('../../../examples/class-tienda-pedidos.diagram.yaml', import.meta.url),
    'utf8',
  ),
).doc!;

/** The `<g>` that wraps or is the drawing of `id`, as one line of the SVG. */
const groupOf = (svg: string, id: string) =>
  svg.split('\n').find((line) => line.includes(`data-id="${id}"`));

describe('relation animations', () => {
  it('turn a relation’s animate field into classes', () => {
    const relation = doc.relations[0]!;
    expect(relationAnimateClasses(relation)).toEqual([]);
    expect(
      relationAnimateClasses({ ...relation, animate: { flow: 'backward', speed: 'fast' } }),
    ).toEqual(['ds-flow', 'ds-flow-backward', 'ds-flow-fast']);
    expect(relationAnimateClasses({ ...relation, animate: { pulse: true } })).toEqual(['ds-pulse']);
  });

  it('animate exported SVGs with CSS only, and leave plain diagrams untouched', async () => {
    const plain = await renderDiagram(doc);
    expect(plain).not.toContain('@keyframes');

    const animated = applyOps(doc, [
      {
        op: 'updateRelation',
        id: 'pedido-contiene-items',
        changes: { animate: { flow: 'forward' } },
      },
    ]).doc;
    const svg = await renderDiagram(animated);
    expect(groupOf(svg, 'pedido-contiene-items')).toContain('class="ds-relation ds-flow"');
    expect(svg).toContain('@keyframes ds-flow');
    expect(svg).toContain('prefers-reduced-motion');
    expect(svg).not.toContain('<script');
  });

  it('use literal theme colours for highlights, so they show without CSS variables', () => {
    expect(effectsCss(lightTheme)).toContain(`stroke:${lightTheme.status.info}`);
  });
});

describe('rendering one step', () => {
  it('leaves out what the step does not show', async () => {
    const svg = await renderDiagram(doc, { step: 0 });
    expect(groupOf(svg, 'cliente')).toBeDefined();
    expect(groupOf(svg, 'pedido')).toBeUndefined();
    expect(svg).not.toContain('data-for="cliente-realiza-pedido"');
  });

  it('dims everything behind the highlight, even for tools that ignore CSS', async () => {
    const svg = await renderDiagram(doc, { step: 2 });
    expect(svg).toContain('<g class="ds-step-dim" opacity="0.3">\n<g class="ds-element');
    expect(svg).toContain(
      '<g class="ds-step-highlight">\n<g class="ds-relation" data-id="pedido-contiene-items"',
    );
    expect(svg).toContain('@keyframes');
  });

  it('explains a step that does not exist', async () => {
    await expect(renderDiagram(doc, { step: 5 })).rejects.toThrow(
      "there is no step 6: 'tienda-pedidos-clases' has 3 steps.",
    );
  });
});
