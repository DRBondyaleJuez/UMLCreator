// @vitest-environment happy-dom
import { readDiagram } from '@diagram/core';
import { describe, expect, it } from 'vitest';
import { viewerData } from '../src/html.js';
import { VIEWER_RUNTIME } from '../src/viewerRuntime.generated.js';
import type { ViewerData } from '../src/viewerData.js';
import { mountViewer } from './viewer.js';

const YAML = `version: 1
id: tienda
type: class
title: Tienda
elements:
  - id: cliente
    kind: class
    name: Cliente
    description: Quien compra.
  - id: pedido
    kind: class
    name: Pedido
relations:
  - id: realiza
    kind: association
    from: cliente
    to: pedido
steps:
  - show: [cliente]
    note: Todo empieza con un Cliente.
  - show: [pedido]
    highlight: [pedido]
`;

async function setup(options = {}) {
  const data = await viewerData(readDiagram(YAML).doc!, { theme: 'light' });
  const root = document.createElement('div');
  document.body.append(root);
  const viewer = mountViewer(root, data, options);
  const item = (id: string) => root.querySelector(`.ds-stage [data-id="${id}"]`)!;
  const buttons = (label: string) =>
    [...root.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label)!;
  return { data, root, viewer, item, buttons };
}

describe('mountViewer', () => {
  it('shows the diagram with a toolbar, and steps through the story', async () => {
    const { root, viewer, item, buttons } = await setup();
    expect(root.querySelector('.ds-stage svg')).not.toBeNull();
    expect(root.querySelector('.ds-viewer-counter')?.textContent).toBe('2 steps');

    buttons('Next step').click();
    expect(viewer.step).toBe(0);
    expect(item('pedido').getAttribute('class')).toContain('ds-hidden');
    expect(root.querySelector('.ds-viewer-caption')?.textContent).toBe(
      'Todo empieza con un Cliente.',
    );

    buttons('Next step').click();
    expect(item('pedido').getAttribute('class')).toBe('ds-element ds-cat-1 ds-step-highlight');
    expect(item('cliente').getAttribute('class')).toContain('ds-step-dim');
    expect(buttons('Next step').disabled).toBe(true);

    buttons('Show the whole diagram').click();
    expect(item('cliente').getAttribute('class')).toBe('ds-element ds-cat-1');
  });

  it('switches theme without losing the step, and steps with the keyboard', async () => {
    const steps: (number | null)[] = [];
    const { root, item, buttons } = await setup({ onStep: (s: number | null) => steps.push(s) });
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    buttons('Switch to the dark theme').click();
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(root.querySelector('svg')?.getAttribute('data-theme')).toBe('dark');
    expect(item('pedido').getAttribute('class')).toContain('ds-step-highlight');
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(steps).toEqual([0, 1, null]);
  });

  it('reports a click on an item, but not a drag that starts on it', async () => {
    const selected: string[] = [];
    const { root, item } = await setup({ onSelect: (id: string) => selected.push(id) });
    const viewport = root.querySelector('.ds-viewport')!;
    const press = (target: Element, type: string, x: number) =>
      target.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: 10 }),
      );
    press(item('pedido'), 'pointerdown', 10);
    press(viewport, 'pointerup', 12);
    press(item('cliente'), 'pointerdown', 10);
    press(viewport, 'pointermove', 60);
    press(viewport, 'pointerup', 60);
    expect(selected).toEqual(['pedido']);
  });

  it('can hide the toolbar and start on a step', async () => {
    const { root, viewer } = await setup({ controls: false, step: 1 });
    expect(root.querySelector('.ds-viewer-bar')).toBeNull();
    expect(viewer.step).toBe(1);
  });

  it('works the same from the inlined JavaScript that HTML exports use', async () => {
    const data: ViewerData = await viewerData(readDiagram(YAML).doc!);
    const mount = new Function(
      `${VIEWER_RUNTIME.replace('export function mountViewer', 'function mountViewer')}\nreturn mountViewer;`,
    )() as typeof mountViewer;
    const root = document.createElement('div');
    const viewer = mount(root, data);
    viewer.setStep(0);
    expect(root.querySelector('[data-id="pedido"]')?.getAttribute('class')).toContain('ds-hidden');
  });
});
