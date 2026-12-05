import { readFileSync } from 'node:fs';
import { applyOps, readDiagram } from '@diagram/core';
import { describe, expect, it } from 'vitest';
import { effectsCss, relationAnimateClasses, storyboardCss } from './effects.js';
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

describe('animated storyboard', () => {
  it('plays each frame for its interval, fading the next one in on top', () => {
    const css = storyboardCss(3, 2000);
    expect(css.startsWith('@media (prefers-reduced-motion: no-preference){')).toBe(true);
    expect(css).toContain('.ds-frame{animation:6000ms linear infinite}');
    // Frame 2 fades in over 2000–2400 ms and is cut after frame 3 has faded in (4400 ms).
    expect(css).toContain(
      '@keyframes ds-frame-2{0%,33.333%{opacity:0}40%,73.333%{opacity:1}73.343%,100%{opacity:0}}',
    );
    expect(css).toContain('.ds-frame-static{opacity:0}');
    // Too short an interval is raised to the minimum; one step needs no animation at all.
    expect(storyboardCss(2, 10)).toContain('animation:1000ms');
    expect(storyboardCss(1)).not.toContain('@keyframes');
  });

  it('draws every step as a frame, with a static fallback and the notes as captions', async () => {
    const svg = await renderDiagram(doc, { animate: { interval: 1500 } });
    expect(svg).toContain('<g class="ds-frame-static">');
    expect(svg.match(/<g class="ds-frame ds-frame-\d" opacity="0">/g)).toHaveLength(3);
    expect(svg).toContain('animation:4500ms');
    expect(svg).toContain('>Todo empieza con un Cliente.</text>');
    // The static frame is the whole diagram; frame 1 shows only Cliente.
    const frame1 = svg.slice(svg.indexOf('ds-frame-1"'), svg.indexOf('ds-frame-2"'));
    expect(frame1).toContain('data-id="cliente"');
    expect(frame1).not.toContain('data-id="pedido"');
    expect(svg.slice(0, svg.indexOf('ds-frame-1"'))).toContain('data-id="producto"');
    // Same input, same file.
    expect(await renderDiagram(doc, { animate: { interval: 1500 } })).toBe(svg);
    expect(svg).not.toContain('<script');
  });

  it('refuses a diagram without steps', async () => {
    const { steps: _steps, ...still } = doc;
    await expect(renderDiagram(still, { animate: {} })).rejects.toThrow('has no steps to animate');
  });
});
