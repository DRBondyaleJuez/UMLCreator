/**
 * Timeline (Gantt) layout. Position means time: the x axis is a calendar drawn to scale, each task
 * is a bar from its start date to its end date, each milestone a diamond on its date. Rows go top
 * to bottom in file order, grouped under their section. Task names go in a column on the left, so
 * they stay readable however short a bar is.
 */
import type { DiagramDocument, DiagramElement, Point } from '@diagram/core';
import type { LayoutResult, LayoutSizes, PositionedNode, Rect, RoutedEdge } from './layout.js';

export interface TimelineLayout {
  /** Width of the left column with the names. */
  labelWidth: number;
  axis: { x0: number; x1: number; y: number };
  ticks: { x: number; label: string }[];
  /** One per row: a task, a milestone, or a section's header. */
  rows: { id: string; y: number; height: number; kind: string }[];
  /** Bottom of the last row, where vertical grid lines end. */
  bottom: number;
}

export const TIMELINE_SPACING = {
  axisHeight: 40,
  row: 34,
  sectionHeader: 30,
  bar: 20,
  milestone: 18,
  gap: 24,
  targetWidth: 760,
} as const;

const DAY = 86_400_000;
const round = (value: number) => {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
};

/** Days since 1970-01-01 for an ISO date (UTC, so the result never depends on the machine). */
export function dayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Math.round(Date.UTC(y!, m! - 1, d!) / DAY);
}

function isoDate(day: number): string {
  return new Date(day * DAY).toISOString().slice(0, 10);
}

export function layoutTimeline(doc: DiagramDocument, sizes: LayoutSizes): LayoutResult {
  const s = TIMELINE_SPACING;
  const elements: (DiagramElement & { start?: string; end?: string; parent?: string })[] =
    doc.elements;
  const sections = elements.filter((e) => e.kind === 'section');
  const items = elements.filter((e) => e.kind !== 'section');
  const dated = items.filter((e) => e.start);
  const starts = dated.map((e) => dayNumber(e.start!));
  const ends = dated.map((e) => dayNumber(e.end ?? e.start!));
  const first = starts.length ? Math.min(...starts) - 1 : 0;
  const last = ends.length ? Math.max(...ends) + 2 : 30;
  const span = Math.max(last - first, 1);
  const perDay = Math.min(48, Math.max(6, s.targetWidth / span));
  const labelWidth = Math.max(120, ...elements.map((e) => sizes.elements[e.id]?.width ?? 0));
  const x0 = labelWidth + s.gap;
  const xOf = (day: number) => x0 + (day - first) * perDay;
  const x1 = xOf(last);

  // Rows: items outside sections first, then each section with its items.
  const rows: TimelineLayout['rows'] = [];
  const nodes: Record<string, PositionedNode> = {};
  let y = s.axisHeight + 8;
  const placeItem = (item: (typeof items)[number]) => {
    if (item.start) {
      const start = dayNumber(item.start);
      if (item.kind === 'milestone') {
        nodes[item.id] = {
          id: item.id,
          x: round(xOf(start) + perDay / 2 - s.milestone / 2),
          y: round(y + (s.row - s.milestone) / 2),
          width: s.milestone,
          height: s.milestone,
          pinned: false,
        };
      } else {
        const end = dayNumber(item.end ?? item.start);
        nodes[item.id] = {
          id: item.id,
          x: round(xOf(start)),
          y: round(y + (s.row - s.bar) / 2),
          width: round(Math.max((end - start + 1) * perDay, 4)),
          height: s.bar,
          pinned: false,
          ...(item.parent ? { parent: item.parent } : {}),
        };
      }
    }
    rows.push({ id: item.id, y: round(y), height: s.row, kind: item.kind });
    y += s.row;
  };
  for (const item of items.filter(
    (e) => !e.parent || !sections.some((sec) => sec.id === e.parent),
  )) {
    placeItem(item);
  }
  for (const section of sections) {
    const top = y;
    rows.push({ id: section.id, y: round(y), height: s.sectionHeader, kind: 'section' });
    y += s.sectionHeader;
    for (const item of items.filter((e) => e.parent === section.id)) placeItem(item);
    nodes[section.id] = {
      id: section.id,
      x: 0,
      y: round(top),
      width: round(x1),
      height: round(y - top),
      pinned: false,
    };
  }
  const bottom = y;

  // Calendar ticks: weeks for short plans, months for long ones.
  const ticks: TimelineLayout['ticks'] = [];
  if (span <= 70) {
    for (let day = first + 1; day <= last; day += 7) {
      ticks.push({ x: round(xOf(day)), label: isoDate(day).slice(5) });
    }
  } else {
    const startDate = new Date(first * DAY);
    let month = Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth() + 1, 1) / DAY;
    while (month <= last) {
      ticks.push({ x: round(xOf(month)), label: isoDate(month).slice(0, 7) });
      const d = new Date(month * DAY);
      month = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / DAY;
    }
  }

  // Dependencies: from the end of one item to the start of the next, with right angles.
  const edges: Record<string, RoutedEdge> = {};
  for (const relation of doc.relations) {
    const a = nodes[relation.from];
    const b = nodes[relation.to];
    if (!a || !b) continue;
    const ay = a.y + a.height / 2;
    const by = b.y + b.height / 2;
    const ax = a.x + a.width;
    let points: Point[];
    if (b.x >= ax + 12) {
      const mx = ax + 6;
      points = [
        { x: ax, y: ay },
        { x: mx, y: ay },
        { x: mx, y: by },
        { x: b.x, y: by },
      ];
    } else {
      // The next item starts before this one ends: go round below.
      const below = (by > ay ? Math.min(b.y, a.y + a.height + 6) : a.y + a.height + 6) + 1;
      points = [
        { x: ax, y: ay },
        { x: ax + 8, y: ay },
        { x: ax + 8, y: below },
        { x: b.x - 8, y: below },
        { x: b.x - 8, y: by },
        { x: b.x, y: by },
      ];
    }
    edges[relation.id] = {
      id: relation.id,
      from: relation.from,
      to: relation.to,
      points: points.map((p) => ({ x: round(p.x), y: round(p.y) })),
      labels: [],
    };
  }

  const ordered: Record<string, PositionedNode> = {};
  for (const element of elements) if (nodes[element.id]) ordered[element.id] = nodes[element.id]!;
  const rects: Rect[] = Object.values(nodes);
  const width = Math.max(x1, ...rects.map((r) => r.x + r.width)) + 16;
  return {
    bounds: { x: 0, y: 0, width: round(width), height: round(bottom + 8) },
    nodes: ordered,
    edges,
    timeline: {
      labelWidth: round(labelWidth),
      axis: { x0: round(x0), x1: round(x1), y: s.axisHeight },
      ticks,
      rows,
      bottom: round(bottom),
    },
  };
}
