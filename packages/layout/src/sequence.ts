/**
 * Sequence diagram layout. Not a graph layout: position means time. Participants are columns in
 * the order of the file; messages are rows, top to bottom, in the order of the file.
 *
 * Besides boxes and lines it returns what only sequence diagrams have: lifelines (the dashed
 * line under each participant), activation bars (a participant is busy between receiving a call
 * and replying), fragments (alt / loop / opt... boxes around messages) and footer boxes (the
 * participants repeated at the bottom).
 */
import type { DiagramDocument, Fragment, Point } from '@diagram/core';
import type {
  LayoutResult,
  LayoutSizes,
  PositionedLabel,
  PositionedNode,
  Rect,
  RoutedEdge,
} from './layout.js';

export interface SequenceLayout {
  lifelines: { id: string; x: number; top: number; bottom: number }[];
  /** The participants repeated under the last message. */
  footers: Record<string, Rect>;
  activations: (Rect & { participant: string; depth: number })[];
  fragments: (Rect & {
    id: string;
    kind: string;
    label?: string;
    /** Dashed dividers between sections (the `else` of an alt). */
    sections: { y: number; label?: string }[];
  })[];
  /** The y of each message's line, in order; the studio uses it to reorder by dragging. */
  rows: { id: string; y: number }[];
}

export const SEQUENCE_SPACING = {
  columnGap: 48,
  headerGap: 28,
  rowGap: 16,
  selfLoopWidth: 36,
  selfLoopHeight: 20,
  activationWidth: 10,
  fragmentTop: 30,
  sectionTop: 24,
  fragmentBottom: 12,
  fragmentPad: 20,
  footerGap: 28,
} as const;

const round = (value: number) => {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
};

/** How many fragments sit inside this one, at most (deeper boxes need more padding outside). */
function innerDepth(
  fragment: Fragment,
  all: readonly Fragment[],
  order: Map<string, number>,
): number {
  const range = (f: Fragment) => [order.get(f.from) ?? 0, order.get(f.to) ?? 0] as const;
  const [a, b] = range(fragment);
  const inside = all.filter((other) => {
    if (other === fragment) return false;
    const [c, d] = range(other);
    return a <= c && d <= b && (a !== c || b !== d);
  });
  return inside.length === 0 ? 0 : 1 + Math.max(...inside.map((f) => innerDepth(f, all, order)));
}

export function layoutSequence(doc: DiagramDocument, sizes: LayoutSizes): LayoutResult {
  const s = SEQUENCE_SPACING;
  const participants = doc.elements;
  const messages = doc.relations;
  const fragments: Fragment[] = doc.type === 'sequence' ? (doc.fragments ?? []) : [];
  const order = new Map(messages.map((m, i) => [m.id, i]));
  const column = new Map(participants.map((p, i) => [p.id, i]));
  const size = (id: string) => sizes.elements[id] ?? { width: 100, height: 40 };
  const labelOf = (id: string) => sizes.labels?.[id]?.find((l) => l.position === 'center');

  // Columns: neighbours a gap apart, then pushed apart until every label fits over its arrow.
  const xs: number[] = [];
  participants.forEach((p, i) => {
    const half = size(p.id).width / 2;
    xs.push(
      i === 0 ? half : xs[i - 1]! + size(participants[i - 1]!.id).width / 2 + s.columnGap + half,
    );
  });
  const push = (fromColumn: number, by: number) => {
    for (let i = fromColumn; i < xs.length; i++) xs[i] = xs[i]! + by;
  };
  for (const m of messages) {
    const a = column.get(m.from);
    const b = column.get(m.to);
    if (a === undefined || b === undefined) continue;
    const label = labelOf(m.id)?.width ?? 0;
    if (a === b) {
      const need = s.activationWidth + s.selfLoopWidth + 8 + label + 12;
      if (a + 1 < xs.length && xs[a + 1]! - xs[a]! < need)
        push(a + 1, need - (xs[a + 1]! - xs[a]!));
      continue;
    }
    const [lo, hi] = a < b ? [a, b] : [b, a];
    const need = label + 2 * s.activationWidth + 24;
    if (xs[hi]! - xs[lo]! < need) push(hi, need - (xs[hi]! - xs[lo]!));
  }

  // Header boxes, bottoms aligned so every lifeline starts at the same height.
  const headerHeight = Math.max(0, ...participants.map((p) => size(p.id).height));
  const nodes: Record<string, PositionedNode> = {};
  participants.forEach((p, i) => {
    const { width, height } = size(p.id);
    nodes[p.id] = {
      id: p.id,
      x: round(xs[i]! - width / 2),
      y: round(headerHeight - height),
      width,
      height,
      pinned: false,
    };
  });

  // Rows, in time order, with room for fragment titles and section dividers.
  const startsAt = new Map<number, Fragment[]>();
  const endsAt = new Map<number, Fragment[]>();
  const sectionsAt = new Map<number, { fragment: Fragment; label?: string }[]>();
  for (const fragment of fragments) {
    const from = order.get(fragment.from);
    const to = order.get(fragment.to);
    if (from === undefined || to === undefined || from > to) continue;
    startsAt.set(from, [...(startsAt.get(from) ?? []), fragment]);
    endsAt.set(to, [...(endsAt.get(to) ?? []), fragment]);
    for (const section of fragment.else ?? []) {
      const at = order.get(section.at);
      if (at === undefined) continue;
      sectionsAt.set(at, [
        ...(sectionsAt.get(at) ?? []),
        { fragment, ...(section.label ? { label: section.label } : {}) },
      ]);
    }
  }
  const span = (f: Fragment) => (order.get(f.to) ?? 0) - (order.get(f.from) ?? 0);
  const fragmentTop = new Map<string, number>();
  const fragmentBottom = new Map<string, number>();
  const sectionYs = new Map<string, { y: number; label?: string }[]>();

  let y = headerHeight + s.headerGap;
  const rows: { id: string; y: number }[] = [];
  messages.forEach((m, i) => {
    // Outer fragments open first.
    for (const fragment of [...(startsAt.get(i) ?? [])].sort((a, b) => span(b) - span(a))) {
      fragmentTop.set(fragment.id, y - 8);
      y += s.fragmentTop;
    }
    for (const { fragment, label } of sectionsAt.get(i) ?? []) {
      sectionYs.set(fragment.id, [
        ...(sectionYs.get(fragment.id) ?? []),
        { y: y - 4, ...(label ? { label } : {}) },
      ]);
      y += s.sectionTop;
    }
    const label = labelOf(m.id);
    y += (label?.height ?? 0) + 2;
    rows.push({ id: m.id, y });
    y += s.rowGap + (m.from === m.to ? s.selfLoopHeight : 0);
    // Inner fragments close first.
    for (const fragment of [...(endsAt.get(i) ?? [])].sort((a, b) => span(a) - span(b))) {
      y += s.fragmentBottom;
      fragmentBottom.set(fragment.id, y - 6);
    }
  });
  const lastY = y;

  // Activation bars: a call (sync) opens one on the receiver; its reply closes it.
  const open = new Map<string, { y: number; depth: number; opener: string }[]>();
  const activations: SequenceLayout['activations'] = [];
  const depthOf = (id: string) => open.get(id)?.length ?? 0;
  const barEdge = (id: string, towardX: number, depth = depthOf(id)) => {
    const x = xs[column.get(id) ?? 0]!;
    if (depth === 0) return x;
    const offset = (depth - 1) * (s.activationWidth / 2);
    return x + offset + (towardX >= x ? s.activationWidth / 2 : -s.activationWidth / 2);
  };
  const edges: Record<string, RoutedEdge> = {};
  const close = (participant: string, bar: { y: number; depth: number }, endY: number) => {
    const x = xs[column.get(participant) ?? 0]!;
    activations.push({
      participant,
      depth: bar.depth,
      x: round(x + (bar.depth - 1) * (s.activationWidth / 2) - s.activationWidth / 2),
      y: round(bar.y),
      width: s.activationWidth,
      height: round(Math.max(endY - bar.y, 8)),
    });
  };
  messages.forEach((m, i) => {
    const rowY = rows[i]!.y;
    // A caller that sends something else wasn't waiting: its unanswered calls end here.
    for (const [participant, stack] of open) {
      if (participant === m.from) continue;
      while (stack.length > 0 && stack.at(-1)!.opener === m.from) {
        close(participant, stack.pop()!, rowY - s.rowGap / 2 - 4);
      }
    }
    const fromX = xs[column.get(m.from) ?? 0]!;
    const toX = xs[column.get(m.to) ?? 0]!;
    let points: Point[];
    if (m.from === m.to) {
      const start = barEdge(m.from, fromX + 1);
      const loop = start + s.selfLoopWidth;
      if (m.kind === 'sync') {
        open.set(m.to, [
          ...(open.get(m.to) ?? []),
          { y: rowY + s.selfLoopHeight - 4, depth: depthOf(m.to) + 1, opener: m.from },
        ]);
      }
      points = [
        { x: start, y: rowY },
        { x: loop, y: rowY },
        { x: loop, y: rowY + s.selfLoopHeight },
        { x: barEdge(m.to, fromX + 1), y: rowY + s.selfLoopHeight },
      ];
    } else {
      const start = barEdge(m.from, toX);
      if (m.kind === 'sync') {
        open.set(m.to, [
          ...(open.get(m.to) ?? []),
          { y: rowY, depth: depthOf(m.to) + 1, opener: m.from },
        ]);
      }
      const end = barEdge(m.to, fromX);
      if (m.kind === 'reply') {
        // The replier stops being busy.
        const bar = (open.get(m.from) ?? []).pop();
        if (bar) close(m.from, bar, rowY);
      }
      points = [
        { x: start, y: rowY },
        { x: end, y: rowY },
      ];
    }
    const label = labelOf(m.id);
    const labels: PositionedLabel[] = label
      ? [
          {
            position: 'center',
            x: round(
              m.from === m.to
                ? points[1]!.x + 8
                : (points[0]!.x + points[1]!.x) / 2 - label.width / 2,
            ),
            y: round(rowY - label.height - 2),
            width: label.width,
            height: label.height,
          },
        ]
      : [];
    edges[m.id] = {
      id: m.id,
      from: m.from,
      to: m.to,
      points: points.map((p) => ({ x: round(p.x), y: round(p.y) })),
      labels,
    };
  });
  // Calls never answered: the bar runs to the end.
  for (const [participant, stack] of open) {
    for (const bar of stack) close(participant, bar, lastY - 8);
  }

  // Fragment boxes span the columns their messages touch, plus padding.
  const fragmentBoxes: SequenceLayout['fragments'] = [];
  for (const fragment of fragments) {
    const top = fragmentTop.get(fragment.id);
    const bottom = fragmentBottom.get(fragment.id);
    if (top === undefined || bottom === undefined) continue;
    const from = order.get(fragment.from)!;
    const to = order.get(fragment.to)!;
    const touched = messages.slice(from, to + 1).flatMap((m) => [m.from, m.to]);
    const cols = touched.map((id) => xs[column.get(id) ?? 0]!);
    const selfLoops = messages
      .slice(from, to + 1)
      .filter((m) => m.from === m.to)
      .map(
        (m) => xs[column.get(m.from) ?? 0]! + s.selfLoopWidth + (labelOf(m.id)?.width ?? 0) + 12,
      );
    const pad = s.fragmentPad + 10 * innerDepth(fragment, fragments, order);
    const left = Math.min(...cols) - pad;
    const right = Math.max(...cols, ...selfLoops) + pad;
    fragmentBoxes.push({
      id: fragment.id,
      kind: fragment.kind,
      ...(fragment.label ? { label: fragment.label } : {}),
      x: round(left),
      y: round(top),
      width: round(right - left),
      height: round(bottom - top),
      sections: sectionYs.get(fragment.id) ?? [],
    });
  }

  // Footers and lifelines.
  const footerTop = lastY + s.footerGap;
  const footers: Record<string, Rect> = {};
  const lifelines: SequenceLayout['lifelines'] = [];
  participants.forEach((p, i) => {
    const { width, height } = size(p.id);
    footers[p.id] = { x: round(xs[i]! - width / 2), y: round(footerTop), width, height };
    lifelines.push({
      id: p.id,
      x: round(xs[i]!),
      top: round(headerHeight),
      bottom: round(footerTop),
    });
  });

  const rects: Rect[] = [
    ...Object.values(nodes),
    ...Object.values(footers),
    ...fragmentBoxes,
    ...Object.values(edges).flatMap((e) => [
      ...e.labels,
      ...e.points.map((p) => ({ ...p, width: 0, height: 0 })),
    ]),
  ];
  const minX = rects.length ? Math.min(...rects.map((r) => r.x)) : 0;
  const minY = rects.length ? Math.min(...rects.map((r) => r.y)) : 0;
  const maxX = rects.length ? Math.max(...rects.map((r) => r.x + r.width)) : 0;
  const maxY = rects.length ? Math.max(...rects.map((r) => r.y + r.height)) : 0;
  return {
    bounds: {
      x: round(minX),
      y: round(minY),
      width: round(maxX - minX),
      height: round(maxY - minY),
    },
    nodes,
    edges,
    sequence: {
      lifelines,
      footers,
      activations: activations.sort((a, b) => a.y - b.y || a.x - b.x),
      fragments: fragmentBoxes,
      rows: rows.map((r) => ({ id: r.id, y: round(r.y) })),
    },
  };
}
