/**
 * Camera moves for steps: which part of the diagram to frame, and the viewport (pan and zoom)
 * that frames it. Pure functions, so they're tested without a browser.
 */
import type { StepState } from '@diagram/core';
import type { LayoutResult } from '@diagram/layout';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

/** The smallest rectangle around the laid-out boxes of `ids`, or null when none has a box. */
export function boundsOf(layout: LayoutResult, ids: Iterable<string>): Rect | null {
  const rects = [...ids].flatMap((id) => (layout.nodes[id] ? [layout.nodes[id]] : []));
  if (rects.length === 0) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return {
    x,
    y,
    width: Math.max(...rects.map((r) => r.x + r.width)) - x,
    height: Math.max(...rects.map((r) => r.y + r.height)) - y,
  };
}

/**
 * What a step should frame: its highlighted items if it has any, else everything visible.
 * Relations have no box of their own, so they count through the elements they join.
 */
export function stepFocus(step: StepState, layout: LayoutResult): Rect | null {
  const ids = step.highlighted.size > 0 ? step.highlighted : step.visible;
  const endpoints = [...ids].flatMap((id) => {
    const edge = layout.edges[id];
    return edge ? [edge.from, edge.to] : [id];
  });
  return boundsOf(layout, endpoints);
}

/**
 * What presentation mode frames: what the step brings in and what it highlights (relations
 * through their ends), so the audience looks at what is new; everything visible when the step
 * adds and highlights nothing.
 */
export function presentFocus(step: StepState, layout: LayoutResult): Rect | null {
  const ids = new Set([...step.entering, ...step.highlighted]);
  if (ids.size === 0) return stepFocus(step, layout);
  const endpoints = [...ids].flatMap((id) => {
    const edge = layout.edges[id];
    return edge ? [edge.from, edge.to] : [id];
  });
  return boundsOf(layout, endpoints) ?? stepFocus(step, layout);
}

/**
 * The viewport that centres `rect` in a screen of `size`, leaving `padding` (a share of the
 * screen) around it, and never zooming past `maxZoom`, so a single small box isn't blown up.
 */
export function viewportToFit(
  rect: Rect,
  size: { width: number; height: number },
  { padding = 0.15, maxZoom = 1, minZoom = 0.1 } = {},
): Viewport {
  const usable = 1 - 2 * padding;
  const zoom = Math.max(
    minZoom,
    Math.min(
      maxZoom,
      (size.width * usable) / Math.max(rect.width, 1),
      (size.height * usable) / Math.max(rect.height, 1),
    ),
  );
  return {
    x: size.width / 2 - (rect.x + rect.width / 2) * zoom,
    y: size.height / 2 - (rect.y + rect.height / 2) * zoom,
    zoom,
  };
}

/** True when the person asked their system for less motion. */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}
