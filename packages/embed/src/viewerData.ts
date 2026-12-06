/**
 * What the read-only viewer needs to show a diagram, prepared ahead of time (see `viewerData`):
 * the SVG in both themes, each step as the classes it puts on items, and the hover tooltips.
 * The viewer itself (browser/viewer.ts) then needs no layout engine, so it stays a few KB.
 */
export type ViewerTheme = 'light' | 'dark';

export interface ViewerStep {
  note?: string;
  /** Ids of the elements and relations this step doesn't show. */
  hidden: string[];
  /** Effect classes per id (dim, highlight, flow, pulse), as in the SVG exports. */
  classes: Record<string, string>;
}

export interface ViewerTip {
  name: string;
  kind: string;
  description?: string;
}

export interface ViewerData {
  title: string;
  /** Name for the "Download source" file, e.g. `tienda.diagram.yaml`. */
  fileName: string;
  /** The diagram file's text. */
  source: string;
  /** The starting theme; `auto` follows the reader's system setting. */
  theme: ViewerTheme | 'auto';
  svg: Record<ViewerTheme, string>;
  steps: ViewerStep[];
  /** Tooltips for items that have a description, by id. */
  tips: Record<string, ViewerTip>;
}

export interface ViewerOptions {
  /** Show the toolbar (zoom, steps, theme, download). Default true. */
  controls?: boolean;
  /** Offer "Download source". Default true. */
  download?: boolean;
  /** The step to start on (0-based); null or unset shows the whole diagram. */
  step?: number | null;
  /**
   * `always`: the mouse wheel zooms. `modifier`: only with Ctrl or ⌘ held, so a diagram embedded in
   * a long page doesn't trap scrolling. Default `always`.
   */
  wheel?: 'always' | 'modifier';
  /** Called whenever the step changes (null: the whole diagram). */
  onStep?: (step: number | null) => void;
  /** Called with the id of an element or relation the reader clicks (not drags). */
  onSelect?: (id: string) => void;
}

export interface ViewerHandle {
  readonly step: number | null;
  setStep(step: number | null): void;
  setTheme(theme: ViewerTheme): void;
  fit(): void;
  /** Stops listening to window and system events. */
  destroy(): void;
}
