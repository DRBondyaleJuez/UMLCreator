import { readFileSync } from 'node:fs';
import { readDiagram, stepStates } from '@diagram/core';
import { layoutGraph } from '@diagram/layout';
import { lightTheme, measureDocument } from '@diagram/render';
import { describe, expect, it } from 'vitest';
import { boundsOf, presentFocus, stepFocus, viewportToFit } from './camera.js';

describe('viewportToFit', () => {
  it('centres the rectangle with padding', () => {
    const view = viewportToFit(
      { x: 0, y: 0, width: 400, height: 200 },
      { width: 1000, height: 1000 },
      { padding: 0.1, maxZoom: 4 },
    );
    expect(view.zoom).toBe(2); // 800 usable px / 400
    // The rectangle's centre (200, 100) lands on the screen's centre (500, 500).
    expect(view.x + 200 * view.zoom).toBe(500);
    expect(view.y + 100 * view.zoom).toBe(500);
  });

  it('never zooms past maxZoom, so one small box is not blown up', () => {
    const view = viewportToFit(
      { x: 10, y: 10, width: 50, height: 30 },
      { width: 800, height: 600 },
    );
    expect(view.zoom).toBe(1);
  });
});

describe('stepFocus', () => {
  it('frames the highlight when there is one, else everything visible', async () => {
    const doc = readDiagram(
      readFileSync(
        new URL('../../../../examples/class-tienda-pedidos.diagram.yaml', import.meta.url),
        'utf8',
      ),
    ).doc!;
    const layout = await layoutGraph(doc, measureDocument(doc, lightTheme));
    const [first, , third] = stepStates(doc);
    expect(stepFocus(first!, layout)).toEqual(boundsOf(layout, ['cliente']));
    // Step 3 highlights a relation: the frame covers the two classes it joins.
    expect(stepFocus(third!, layout)).toEqual(boundsOf(layout, ['pedido', 'item-pedido']));
    expect(boundsOf(layout, ['nope'])).toBeNull();
  });
});

describe('presentFocus', () => {
  it('frames what a step brings in, with the ends of new relations', async () => {
    const doc = readDiagram(
      readFileSync(
        new URL('../../../../examples/class-tienda-pedidos.diagram.yaml', import.meta.url),
        'utf8',
      ),
    ).doc!;
    const layout = await layoutGraph(doc, measureDocument(doc, lightTheme));
    const [first, second, third] = stepStates(doc);
    expect(presentFocus(first!, layout)).toEqual(boundsOf(layout, ['cliente']));
    // Step 2 adds Pedido and the relation from Cliente, so both classes are in frame.
    expect(presentFocus(second!, layout)).toEqual(boundsOf(layout, ['cliente', 'pedido']));
    expect(presentFocus(third!, layout)).toEqual(
      boundsOf(layout, ['pedido', 'item-pedido', 'producto']),
    );
  });
});
