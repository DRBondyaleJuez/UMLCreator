/**
 * Which panels around the canvas are open, and how big they are. This is a preference of the
 * person using the studio, not diagram state, so it is kept in the browser's localStorage and never
 * in a diagram file.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

export type PanelId = 'files' | 'source' | 'inspector';

export interface PanelState {
  open: boolean;
  /** Width (files, source) or height (inspector) in CSS pixels. */
  size: number;
}

export type Panels = Record<PanelId, PanelState>;

interface PanelSpec {
  label: string;
  /** x: the panel is a column and its border moves left/right; y: a row, moving up/down. */
  axis: 'x' | 'y';
  /** Which way the border moves to make the panel bigger: +1 right/down, -1 left/up. */
  grows: 1 | -1;
  min: number;
  default: number;
  /** Never more than this share of the window, so the canvas always keeps some room. */
  maxShare: number;
}

export const PANEL_SPECS: Record<PanelId, PanelSpec> = {
  files: { label: 'Files', axis: 'x', grows: 1, min: 140, default: 220, maxShare: 0.3 },
  source: { label: 'Source', axis: 'x', grows: -1, min: 260, default: 380, maxShare: 0.5 },
  inspector: { label: 'Inspector', axis: 'y', grows: -1, min: 120, default: 220, maxShare: 0.6 },
};

export const PANEL_IDS = Object.keys(PANEL_SPECS) as PanelId[];

/** Keeps a size between the panel's minimum and its share of the window. */
export function clampSize(id: PanelId, size: number, viewport: number): number {
  const spec = PANEL_SPECS[id];
  const max = Math.max(spec.min, Math.floor(viewport * spec.maxShare));
  return Math.round(Math.min(max, Math.max(spec.min, size)));
}

export function defaultPanels(): Panels {
  return Object.fromEntries(
    PANEL_IDS.map((id) => [id, { open: true, size: PANEL_SPECS[id].default }]),
  ) as Panels;
}

/** Reads saved panels, falling back to the defaults for anything missing or malformed. */
export function loadPanels(raw: string | null): Panels {
  const panels = defaultPanels();
  let saved: unknown;
  try {
    saved = raw ? JSON.parse(raw) : null;
  } catch {
    return panels;
  }
  if (!saved || typeof saved !== 'object') return panels;
  for (const id of PANEL_IDS) {
    const entry = (saved as Record<string, unknown>)[id] as Partial<PanelState> | undefined;
    if (!entry || typeof entry !== 'object') continue;
    if (typeof entry.open === 'boolean') panels[id].open = entry.open;
    if (typeof entry.size === 'number' && Number.isFinite(entry.size)) {
      panels[id].size = Math.max(PANEL_SPECS[id].min, Math.round(entry.size));
    }
  }
  return panels;
}

/**
 * The studio grid's tracks. Each panel has its own track and a thin splitter track next to it; a
 * hidden panel's tracks shrink to 0. CSS `min()` keeps a saved size from swallowing the canvas when
 * the window is smaller than it was.
 */
export function gridTemplate(panels: Panels): { columns: string; rows: string } {
  const track = (id: PanelId) => {
    const spec = PANEL_SPECS[id];
    const unit = spec.axis === 'x' ? 'vw' : 'vh';
    return panels[id].open ? `min(${panels[id].size}px, ${spec.maxShare * 100}${unit})` : '0px';
  };
  const splitter = (id: PanelId) => (panels[id].open ? 'var(--splitter-size)' : '0px');
  return {
    columns: `${track('files')} ${splitter('files')} minmax(0, 1fr) ${splitter('source')} ${track('source')}`,
    rows: `auto minmax(0, 1fr) ${splitter('inspector')} ${track('inspector')} auto`,
  };
}

const STORAGE_KEY = 'diagram-studio.panels';

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

interface PanelStore {
  panels: Panels;
  setOpen(id: PanelId, open: boolean): void;
  toggle(id: PanelId): void;
  /** Sets a size, clamped to the panel's limits for a window `viewport` px wide (or tall). */
  resize(id: PanelId, size: number, viewport: number): void;
  reset(id: PanelId): void;
}

export const panelStore = createStore<PanelStore>()((set, get) => {
  const update = (id: PanelId, changes: Partial<PanelState>) =>
    set({ panels: { ...get().panels, [id]: { ...get().panels[id], ...changes } } });
  return {
    panels: loadPanels(storage()?.getItem(STORAGE_KEY) ?? null),
    setOpen: (id, open) => update(id, { open }),
    toggle: (id) => update(id, { open: !get().panels[id].open }),
    resize: (id, size, viewport) => update(id, { size: clampSize(id, size, viewport) }),
    reset: (id) => update(id, { size: PANEL_SPECS[id].default }),
  };
});

panelStore.subscribe((state) => {
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(state.panels));
  } catch {
    // Storage full or blocked: panels still work, they just won't be remembered.
  }
});

export const usePanels = <T>(selector: (state: PanelStore) => T): T =>
  useStore(panelStore, selector);
