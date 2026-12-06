import type { KeyboardEvent, PointerEvent } from 'react';
import { PANEL_SPECS, panelStore, usePanels, type PanelId } from './panels.js';

const KEY_STEP = 16;

const viewportFor = (id: PanelId) =>
  PANEL_SPECS[id].axis === 'x' ? window.innerWidth : window.innerHeight;

/**
 * The border between a panel and the canvas. Drag it to resize the panel, double-click it to go
 * back to the default size, or focus it with Tab and use the arrow keys.
 */
export function Splitter({ panel }: { panel: PanelId }) {
  const spec = PANEL_SPECS[panel];
  const size = usePanels((s) => s.panels[panel].size);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    const position = (e: { clientX: number; clientY: number }) =>
      spec.axis === 'x' ? e.clientX : e.clientY;
    const start = position(event);
    const startSize = panelStore.getState().panels[panel].size;
    // Pointer capture keeps the drag going when the pointer runs over the canvas or leaves the
    // window; the body class keeps the resize cursor and stops text from being selected meanwhile.
    handle.setPointerCapture(event.pointerId);
    handle.classList.add('dragging');
    document.body.classList.add(`resizing-${spec.axis}`);
    const move = (e: globalThis.PointerEvent) =>
      panelStore
        .getState()
        .resize(panel, startSize + spec.grows * (position(e) - start), viewportFor(panel));
    const stop = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', stop);
      handle.removeEventListener('pointercancel', stop);
      handle.classList.remove('dragging');
      document.body.classList.remove(`resizing-${spec.axis}`);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = spec.axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    const direction = event.key === keys[0] ? -1 : event.key === keys[1] ? 1 : 0;
    if (direction === 0) return;
    event.preventDefault();
    panelStore
      .getState()
      .resize(panel, size + spec.grows * direction * KEY_STEP, viewportFor(panel));
  };

  return (
    <div
      className={`splitter splitter-${spec.axis} splitter-${panel}`}
      role="separator"
      // A separator between columns is a vertical line, between rows a horizontal one.
      aria-orientation={spec.axis === 'x' ? 'vertical' : 'horizontal'}
      aria-label={`Resize the ${spec.label} panel`}
      aria-valuenow={size}
      aria-valuemin={spec.min}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={onPointerDown}
      onDoubleClick={() => panelStore.getState().reset(panel)}
      onKeyDown={onKeyDown}
    />
  );
}

/** The × in a panel's header. */
export function HidePanelButton({ panel }: { panel: PanelId }) {
  const label = PANEL_SPECS[panel].label;
  return (
    <button
      className="panel-hide"
      title={`Hide the ${label} panel (show it again from the toolbar)`}
      aria-label={`Hide the ${label} panel`}
      onClick={() => panelStore.getState().setOpen(panel, false)}
    >
      ×
    </button>
  );
}

/** A small window outline with the panel's region filled in, like editors use for these toggles. */
function PanelIcon({ panel }: { panel: PanelId }) {
  const region = { files: [2, 3, 4, 10], source: [10, 3, 4, 10], inspector: [2, 9, 12, 4] }[panel];
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" fill="none" stroke="currentColor" />
      <rect x={region[0]} y={region[1]} width={region[2]} height={region[3]} fill="currentColor" />
    </svg>
  );
}

/** Toolbar buttons that show or hide each panel. */
export function PanelToggles() {
  const panels = usePanels((s) => s.panels);
  return (
    <span className="panel-toggles" role="group" aria-label="Panels">
      {(['files', 'source', 'inspector'] as const).map((id) => (
        <button
          key={id}
          className="panel-toggle"
          aria-pressed={panels[id].open}
          aria-label={`${PANEL_SPECS[id].label} panel`}
          title={`${panels[id].open ? 'Hide' : 'Show'} the ${PANEL_SPECS[id].label} panel`}
          onClick={() => panelStore.getState().toggle(id)}
        >
          <PanelIcon panel={id} />
        </button>
      ))}
    </span>
  );
}
