/**
 * The read-only diagram viewer that runs in the browser: pan and zoom, fit, hover tooltips, the
 * step player, a light/dark switch and "Download source". It shows SVG rendered beforehand
 * (`ViewerData`), so it has no dependencies and no layout engine.
 *
 * HTML exports inline this file as plain JavaScript (`pnpm viewer` regenerates
 * src/viewerRuntime.generated.ts from it), so it must not import anything at run time.
 */
import type { ViewerData, ViewerHandle, ViewerOptions, ViewerTheme } from '../src/viewerData.js';

export function mountViewer(
  root: HTMLElement,
  data: ViewerData,
  options: ViewerOptions = {},
): ViewerHandle {
  const doc = root.ownerDocument;
  const make = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
    text?: string,
  ) => {
    const node = doc.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const steps = data.steps.map((step) => ({ ...step, hidden: new Set(step.hidden) }));
  const controls = options.controls !== false;
  root.classList.add('ds-viewer');
  if (!controls) root.classList.add('ds-no-controls');
  if (!root.hasAttribute('tabindex')) root.tabIndex = 0;
  root.setAttribute('role', 'figure');
  root.setAttribute('aria-label', data.title);

  const viewport = make('div', 'ds-viewport');
  const stage = make('div', 'ds-stage');
  viewport.append(stage);
  const caption = make('p', 'ds-viewer-caption');
  caption.hidden = true;
  caption.setAttribute('aria-live', 'polite');
  const tooltip = make('div', 'ds-tooltip');
  tooltip.hidden = true;
  tooltip.setAttribute('role', 'tooltip');
  const bar = make('div', 'ds-viewer-bar');
  root.replaceChildren(viewport, caption, tooltip, ...(controls ? [bar] : []));

  const systemDark =
    typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
  let chosenTheme = data.theme !== 'auto';
  let theme: ViewerTheme =
    data.theme === 'auto' ? (systemDark?.matches ? 'dark' : 'light') : data.theme;
  let step: number | null = null;
  let view = { x: 0, y: 0, k: 1 };
  let size = { width: 0, height: 0 };
  /** True once the reader pans or zooms: then resizing no longer re-fits. */
  let moved = false;
  let mounted = false;

  // ---- toolbar
  const button = (label: string, title: string, onClick: () => void) => {
    const node = make('button', 'ds-viewer-button', label);
    node.type = 'button';
    node.title = title;
    node.setAttribute('aria-label', title);
    node.addEventListener('click', onClick);
    return node;
  };
  const zoomBy = (factor: number) => {
    const box = viewport.getBoundingClientRect();
    zoomAt(factor, box.width / 2, box.height / 2);
  };
  const prev = button('◀', 'Previous step', () => go(-1));
  const next = button('▶', 'Next step', () => go(1));
  const counter = make('span', 'ds-viewer-counter');
  const all = button('All', 'Show the whole diagram', () => setStep(null));
  const themeButton = button('', '', () => {
    chosenTheme = true;
    setTheme(theme === 'dark' ? 'light' : 'dark');
  });
  bar.append(
    button('−', 'Zoom out', () => zoomBy(1 / 1.25)),
    button('+', 'Zoom in', () => zoomBy(1.25)),
    button('Fit', 'Fit the diagram to the view', () => {
      moved = false;
      fit();
    }),
  );
  if (steps.length > 0) bar.append(make('span', 'ds-viewer-divider'), prev, counter, next, all);
  bar.append(make('span', 'ds-viewer-spacer'), themeButton);
  if (options.download !== false) {
    bar.append(button('Download source', `Download ${data.fileName}`, download));
  }

  // ---- drawing
  function draw() {
    stage.innerHTML = data.svg[theme];
    const svg = stage.querySelector('svg');
    size = {
      width: Number(svg?.getAttribute('width')) || 0,
      height: Number(svg?.getAttribute('height')) || 0,
    };
    root.setAttribute('data-theme', theme);
    const other = theme === 'dark' ? 'light' : 'dark';
    themeButton.textContent = theme === 'dark' ? '☀' : '☾';
    themeButton.title = `Switch to the ${other} theme`;
    themeButton.setAttribute('aria-label', themeButton.title);
    applyStep();
  }

  function applyStep() {
    const state = step === null ? null : steps[step];
    for (const item of stage.querySelectorAll<SVGElement>('[data-id],[data-for]')) {
      const id = item.getAttribute('data-id') ?? item.getAttribute('data-for') ?? '';
      if (item.dataset.base === undefined) item.dataset.base = item.getAttribute('class') ?? '';
      const extra = !state ? '' : state.hidden.has(id) ? 'ds-hidden' : (state.classes[id] ?? '');
      item.setAttribute('class', `${item.dataset.base} ${extra}`.trim());
    }
    caption.textContent = state?.note ?? '';
    caption.hidden = !state?.note;
    counter.textContent =
      step === null ? `${steps.length} steps` : `Step ${step + 1} of ${steps.length}`;
    prev.disabled = step === null || step === 0;
    next.disabled = step === steps.length - 1;
    all.disabled = step === null;
  }

  function setStep(value: number | null) {
    const clamped = value === null ? null : Math.max(0, Math.min(steps.length - 1, value));
    if (clamped === step || steps.length === 0) return;
    step = clamped;
    applyStep();
    if (mounted) options.onStep?.(step);
  }

  function go(delta: number) {
    setStep(step === null ? (delta > 0 ? 0 : null) : step + delta);
  }

  function setTheme(value: ViewerTheme) {
    if (value === theme) return;
    theme = value;
    draw();
  }

  // ---- pan and zoom
  function show() {
    stage.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
  }

  function fit() {
    const box = viewport.getBoundingClientRect();
    if (!box.width || !box.height || !size.width || !size.height) return;
    const pad = 16;
    const k = Math.min(
      (box.width - pad * 2) / size.width,
      (box.height - pad * 2) / size.height,
      1.5,
    );
    view = { k, x: (box.width - size.width * k) / 2, y: (box.height - size.height * k) / 2 };
    show();
  }

  function zoomAt(factor: number, x: number, y: number) {
    const k = Math.max(0.1, Math.min(8, view.k * factor));
    const f = k / view.k;
    view = { k, x: x - (x - view.x) * f, y: y - (y - view.y) * f };
    moved = true;
    show();
  }

  viewport.addEventListener(
    'wheel',
    (event) => {
      if (options.wheel === 'modifier' && !event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const box = viewport.getBoundingClientRect();
      zoomAt(Math.exp(-event.deltaY * 0.0015), event.clientX - box.left, event.clientY - box.top);
    },
    { passive: false },
  );

  // A press that ends where it started (within a few pixels) is a click: it selects the item
  // under it. Anything longer is a drag that pans the view.
  let drag: {
    id: number;
    x: number;
    y: number;
    startX: number;
    startY: number;
    target: string | null;
  } | null = null;
  viewport.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const item = event.target instanceof Element ? event.target.closest('[data-id]') : null;
    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
      target: item?.getAttribute('data-id') ?? null,
    };
    viewport.setPointerCapture?.(event.pointerId);
    viewport.classList.add('ds-dragging');
    tooltip.hidden = true;
  });
  viewport.addEventListener('pointermove', (event) => {
    if (drag && drag.id === event.pointerId) {
      view = { ...view, x: view.x + event.clientX - drag.x, y: view.y + event.clientY - drag.y };
      drag = { ...drag, x: event.clientX, y: event.clientY };
      moved = true;
      show();
      return;
    }
    showTip(event);
  });
  const endDrag = () => {
    drag = null;
    viewport.classList.remove('ds-dragging');
  };
  viewport.addEventListener('pointerup', (event) => {
    const press = drag;
    endDrag();
    if (!press || press.id !== event.pointerId || !press.target || !options.onSelect) return;
    if (Math.hypot(event.clientX - press.startX, event.clientY - press.startY) < 4) {
      options.onSelect(press.target);
    }
  });
  viewport.addEventListener('pointercancel', endDrag);
  viewport.addEventListener('pointerleave', () => (tooltip.hidden = true));

  // ---- tooltips
  function showTip(event: PointerEvent) {
    const target = event.target instanceof Element ? event.target.closest('[data-id]') : null;
    const id = target?.getAttribute('data-id');
    const tip = id ? data.tips[id] : undefined;
    if (!tip) {
      tooltip.hidden = true;
      return;
    }
    const name = make('strong', '', tip.name);
    const kind = make('span', 'ds-tooltip-kind', tip.kind);
    const parts: Node[] = [name, kind];
    if (tip.description) parts.push(make('p', '', tip.description));
    tooltip.replaceChildren(...parts);
    const box = root.getBoundingClientRect();
    tooltip.style.left = `${Math.min(event.clientX - box.left + 14, box.width - 290)}px`;
    tooltip.style.top = `${event.clientY - box.top + 14}px`;
    tooltip.hidden = false;
  }

  // ---- keyboard
  root.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key;
    if (key === 'ArrowRight' || key === 'PageDown') go(1);
    else if (key === 'ArrowLeft' || key === 'PageUp') go(-1);
    else if (key === 'Home' && steps.length > 0) setStep(0);
    else if (key === 'End' && steps.length > 0) setStep(steps.length - 1);
    else if (key === 'Escape') setStep(null);
    else if (key === '+' || key === '=') zoomBy(1.25);
    else if (key === '-') zoomBy(1 / 1.25);
    else if (key === '0' || key === 'f') {
      moved = false;
      fit();
    } else return;
    event.preventDefault();
  });

  // ---- download
  function download() {
    const blob = new Blob([data.source], { type: 'text/yaml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = doc.createElement('a');
    link.href = url;
    link.download = data.fileName;
    doc.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ---- system events
  const onSystemTheme = () => {
    if (!chosenTheme) setTheme(systemDark?.matches ? 'dark' : 'light');
  };
  systemDark?.addEventListener('change', onSystemTheme);
  const resize =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          if (!moved) fit();
        })
      : null;
  resize?.observe(viewport);

  draw();
  // The starting step is not a change: onStep only reports what the reader does afterwards.
  if (options.step !== undefined && options.step !== null) setStep(options.step);
  mounted = true;
  fit();

  return {
    get step() {
      return step;
    },
    setStep,
    setTheme: (value) => {
      chosenTheme = true;
      setTheme(value);
    },
    fit: () => {
      moved = false;
      fit();
    },
    destroy() {
      systemDark?.removeEventListener('change', onSystemTheme);
      resize?.disconnect();
    },
  };
}
