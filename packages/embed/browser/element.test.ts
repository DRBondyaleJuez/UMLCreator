// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineDiagramView, type DiagramViewElement } from './element.js';

const YAML = `version: 1
id: tienda
type: class
title: Tienda
elements:
  - id: cliente
    kind: class
    name: Cliente
  - id: pedido
    kind: class
    name: Pedido
relations: []
steps:
  - show: [cliente]
  - show: [pedido]
`;

defineDiagramView();

/** Resolves with the first `type` event the element sends. */
const next = (element: Element, type: string) =>
  new Promise<CustomEvent>((resolve) =>
    element.addEventListener(type, (event) => resolve(event as CustomEvent), { once: true }),
  );

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('<diagram-view>', () => {
  it('shows YAML written inside it, in a shadow root, on the first step', async () => {
    const element = document.createElement('diagram-view') as DiagramViewElement;
    element.setAttribute('steps', '');
    element.innerHTML = `<script type="text/yaml">\n    ${YAML.split('\n').join('\n    ')}</script>`;
    const loaded = next(element, 'diagram-load');
    document.body.append(element);
    expect((await loaded).detail).toEqual({ title: 'Tienda', steps: 2 });

    const shadow = element.shadowRoot!;
    expect(shadow.querySelector('style')?.textContent).toContain('.ds-viewer');
    expect(element.step).toBe(0);
    expect(shadow.querySelector('[data-id="pedido"]')?.getAttribute('class')).toContain(
      'ds-hidden',
    );
    // No `controls` attribute: no toolbar.
    expect(shadow.querySelector('.ds-viewer-bar')).toBeNull();

    const stepped = next(element, 'diagram-step');
    element.step = 1;
    expect((await stepped).detail).toEqual({ step: 1, steps: 2 });
  });

  it('downloads src and shows a readable error when it fails', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith('ok.diagram.yaml') ? new Response(YAML) : new Response('', { status: 404 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const good = document.createElement('diagram-view');
    good.setAttribute('src', 'https://x.org/ok.diagram.yaml');
    good.setAttribute('controls', '');
    const loaded = next(good, 'diagram-load');
    document.body.append(good);
    await loaded;
    expect(good.shadowRoot!.querySelector('.ds-viewer-bar')).not.toBeNull();

    const bad = document.createElement('diagram-view');
    bad.setAttribute('src', 'https://x.org/missing.diagram.yaml');
    const failed = next(bad, 'diagram-error');
    document.body.append(bad);
    expect((await failed).detail.message).toContain('404');
    expect(bad.shadowRoot!.querySelector('[role="alert"]')?.textContent).toContain(
      'This diagram cannot be shown',
    );
  });
});
