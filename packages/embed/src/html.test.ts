import { readdirSync, readFileSync } from 'node:fs';
import { readDiagram } from '@diagram/core';
import { describe, expect, it } from 'vitest';
import { compileViewer, VIEWER_SOURCE } from '../scripts/compileViewer.js';
import { exportHtml, scriptJson, viewerData } from './html.js';
import { VIEWER_RUNTIME } from './viewerRuntime.generated.js';

const examples = new URL('../../../examples/', import.meta.url);
const load = (name: string) => readFileSync(new URL(name, examples), 'utf8');
const tienda = load('class-tienda-pedidos.diagram.yaml');

describe('exportHtml', () => {
  it('makes one page with the viewer, both themes and the source inlined', async () => {
    const html = await exportHtml(readDiagram(tienda).doc!, { source: tienda });
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<title>Tienda online – modelo de pedidos</title>');
    expect(html).toContain('function mountViewer(');
    const json = /<script type="application\/json" id="ds-data">(.*)<\/script>/.exec(html)![1]!;
    const data = JSON.parse(json);
    expect(data.source).toBe(tienda);
    expect(data.svg.dark).toContain('data-theme="dark"');
    expect(data.steps).toHaveLength(3);
    // Nothing is fetched: no external scripts, styles, images or fonts (only #refs inside the SVG).
    expect(html).not.toMatch(/\s(src|href)="(?!#)|url\((?!#)|@import/);
    expect(await exportHtml(readDiagram(tienda).doc!, { source: tienda })).toBe(html);
  });

  it('stays under 300 KB for every example', async () => {
    for (const name of readdirSync(examples).filter((f) => f.endsWith('.diagram.yaml'))) {
      const html = await exportHtml(readDiagram(load(name)).doc!);
      expect(Buffer.byteLength(html), name).toBeLessThan(300 * 1024);
    }
  });

  it('keeps text that looks like HTML inert', () => {
    expect(scriptJson({ note: '</script><script>alert(1)</script>' })).not.toContain('</');
  });
});

describe('viewerData', () => {
  it('turns each step into hidden ids and effect classes', async () => {
    const data = await viewerData(readDiagram(tienda).doc!);
    expect(data.steps[0]).toMatchObject({ note: 'Todo empieza con un Cliente.' });
    expect(data.steps[0]!.hidden).toContain('pedido');
    expect(data.steps[2]!.classes['pedido-contiene-items']).toBe('ds-step-highlight');
    expect(data.steps[2]!.classes['cliente']).toBe('ds-step-dim');
    expect(data.fileName).toBe('tienda-pedidos-clases.diagram.yaml');
  });

  it('collects descriptions for tooltips', async () => {
    const data = await viewerData(readDiagram(load('c4-tienda.diagram.yaml')).doc!);
    expect(data.tips['tienda']).toEqual({
      name: 'Tienda online',
      kind: 'system',
      description: 'Permite buscar, comprar y pagar productos.',
    });
  });
});

describe('viewer runtime', () => {
  it('is up to date with browser/viewer.ts (run `pnpm viewer` if this fails)', () => {
    expect(VIEWER_RUNTIME).toBe(compileViewer(readFileSync(VIEWER_SOURCE, 'utf8')));
  });
});
