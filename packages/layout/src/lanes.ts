/**
 * Swimlane layout for activity diagrams. A swimlane is a column per role ("Cliente", "Tienda");
 * every action sits in the lane of whoever does it, and the flow runs top to bottom across lanes.
 *
 * ELK has no swimlanes, so this lays the flow out with ELK first (ignoring lanes, flowing down),
 * keeps the vertical order it found, and then moves each node sideways into its lane column. Lines
 * are redrawn with right angles between the new positions.
 */
import { DIAGRAM_TYPES, type DiagramDocument, type Point } from '@diagram/core';
import {
  layoutGraph,
  layoutGraphInput,
  type LayoutResult,
  type LayoutSizes,
  type PositionedLabel,
  type PositionedNode,
  type Rect,
  type RoutedEdge,
} from './layout.js';

export const LANE_SPACING = {
  /** Height of the band with the lane's name. */
  header: 36,
  pad: 24,
  gap: 32,
  backEdgeGap: 14,
} as const;

const round = (value: number) => {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
};

/** Does an axis-aligned segment pass through the inside of a box? */
function crosses(a: Point, b: Point, box: Rect): boolean {
  const inset = 2;
  const [x0, x1] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
  const [y0, y1] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
  return (
    x1 > box.x + inset &&
    x0 < box.x + box.width - inset &&
    y1 > box.y + inset &&
    y0 < box.y + box.height - inset
  );
}

/**
 * A downward line with right angles that doesn't run through other boxes: try bending just
 * above the target, then just below the source, then go round through a free vertical channel.
 */
function downRoute(from: Rect, to: Rect, all: Rect[], skip: Set<string>): Point[] {
  const sx = from.x + from.width / 2;
  const tx = to.x + to.width / 2;
  const start = { x: sx, y: from.y + from.height };
  const end = { x: tx, y: to.y };
  const others = (all as (Rect & { id?: string })[]).filter(
    (r) => r !== from && r !== to && !(r.id && skip.has(r.id)),
  );
  const clear = (route: Point[]) =>
    route.every((p, i) => i === 0 || others.every((box) => !crosses(route[i - 1]!, p, box)));
  const nearTarget = to.y - 14;
  const nearSource = start.y + 14;
  const candidates: Point[][] =
    Math.abs(sx - tx) < 1
      ? [[start, end]]
      : [
          [start, { x: sx, y: nearTarget }, { x: tx, y: nearTarget }, end],
          [start, { x: sx, y: nearSource }, { x: tx, y: nearSource }, end],
        ];
  const found = candidates.find(clear);
  if (found) return found;
  // Round the side: a vertical channel right of every box between the two levels.
  const between = others.filter((r) => r.y < to.y && r.y + r.height > start.y);
  const channel = Math.max(sx, tx, ...between.map((r) => r.x + r.width)) + 16;
  return [
    start,
    { x: sx, y: nearSource },
    { x: channel, y: nearSource },
    { x: channel, y: nearTarget },
    { x: tx, y: nearTarget },
    end,
  ];
}

export async function layoutLanes(doc: DiagramDocument, sizes: LayoutSizes): Promise<LayoutResult> {
  const s = LANE_SPACING;
  const containerKinds = DIAGRAM_TYPES[doc.type].containerKinds;
  const lanes = doc.elements.filter((e) => containerKinds.includes(e.kind));
  if (lanes.length === 0) return layoutGraph(doc, sizes);
  const laneIds = new Set(lanes.map((l) => l.id));
  const inner = doc.elements.filter((e) => !laneIds.has(e.id));
  const size = (id: string) => sizes.elements[id] ?? { width: 100, height: 40 };

  // 1. The flow, without lanes, top to bottom.
  const flow = await layoutGraphInput({
    direction: 'down',
    nodes: inner.map((e) => ({ id: e.id, ...size(e.id) })),
    edges: doc.relations.map((r) => ({
      id: r.id,
      from: r.from,
      to: r.to,
      labels: sizes.labels?.[r.id] ?? [],
    })),
  });

  // 2. Which lane each node is in; nodes outside every lane get a lane of their own, first.
  const laneOf = (id: string) => {
    const element = doc.elements.find((e) => e.id === id);
    const parent = element && 'parent' in element ? element.parent : undefined;
    return parent && laneIds.has(parent) ? parent : '';
  };
  const columns = [
    ...(inner.some((e) => laneOf(e.id) === '') ? [''] : []),
    ...lanes.map((l) => l.id),
  ];
  const minY = Math.min(...inner.map((e) => flow.nodes[e.id]!.y), 0);
  const top = s.header + s.pad;

  // 3. Within a lane, nodes on the same level (overlapping heights) sit side by side.
  const nodes: Record<string, PositionedNode> = {};
  let x = 0;
  let bottom = top;
  for (const column of columns) {
    const members = inner
      .filter((e) => laneOf(e.id) === column)
      .map((e) => flow.nodes[e.id]!)
      .sort((a, b) => a.y - b.y || a.x - b.x);
    const levels: PositionedNode[][] = [];
    for (const node of members) {
      const level = levels.find((l) =>
        l.some((other) => node.y < other.y + other.height && other.y < node.y + node.height),
      );
      if (level) level.push(node);
      else levels.push([node]);
    }
    const levelWidth = (level: PositionedNode[]) =>
      level.reduce((sum, n) => sum + n.width, 0) + s.gap * (level.length - 1);
    const titleWidth = column ? size(column).width : 0;
    const width = Math.max(titleWidth, ...levels.map(levelWidth), 80) + 2 * s.pad;
    for (const level of levels) {
      let cursor = x + (width - levelWidth(level)) / 2;
      for (const node of [...level].sort((a, b) => a.x - b.x)) {
        const y = node.y - minY + top;
        nodes[node.id] = { ...node, x: round(cursor), y: round(y), pinned: false };
        cursor += node.width + s.gap;
        bottom = Math.max(bottom, y + node.height);
      }
    }
    if (column) {
      nodes[column] = {
        id: column,
        x: round(x),
        y: 0,
        width: round(width),
        height: 0,
        pinned: false,
      };
    }
    x += width;
  }
  const height = bottom + s.pad;
  for (const lane of lanes) nodes[lane.id]!.height = round(height);
  const right = x;

  // 4. Lines with right angles: down between levels, around the right side when going back up.
  const edges: Record<string, RoutedEdge> = {};
  let backEdges = 0;
  for (const relation of doc.relations) {
    const from = nodes[relation.from];
    const to = nodes[relation.to];
    if (!from || !to) continue;
    const sx = from.x + from.width / 2;
    const tx = to.x + to.width / 2;
    let points: Point[];
    let labelAt: (size: { width: number; height: number }) => Point;
    if (to.y >= from.y + from.height) {
      points = downRoute(from, to, Object.values(nodes), laneIds);
      // On the horizontal stretch if there is one (two lines leaving one decision then get
      // different spots), otherwise beside the line just under the source.
      const horizontal = points.findIndex(
        (p, i) => i > 0 && p.y === points[i - 1]!.y && p.x !== points[i - 1]!.x,
      );
      labelAt = (size) => {
        if (horizontal > 0) {
          const a = points[horizontal - 1]!;
          const b = points[horizontal]!;
          return { x: (a.x + b.x) / 2 - size.width / 2, y: a.y - size.height - 2 };
        }
        return { x: points[0]!.x + 6, y: points[0]!.y + 2 };
      };
    } else if (to.y + to.height <= from.y) {
      const lane = right + s.backEdgeGap * ++backEdges;
      const sy = from.y + from.height / 2;
      const ty = to.y + to.height / 2;
      points = [
        { x: from.x + from.width, y: sy },
        { x: lane, y: sy },
        { x: lane, y: ty },
        { x: to.x + to.width, y: ty },
      ];
      labelAt = () => ({ x: lane + 4, y: (sy + ty) / 2 });
    } else {
      // Same level: side to side.
      const leftToRight = tx > sx;
      const y = from.y + from.height / 2;
      points = [
        { x: leftToRight ? from.x + from.width : from.x, y },
        { x: leftToRight ? to.x : to.x + to.width, y: to.y + to.height / 2 },
      ];
      labelAt = (size) => ({
        x: (points[0]!.x + points[1]!.x) / 2 - size.width / 2,
        y: y - size.height - 2,
      });
    }
    const labels: PositionedLabel[] = (sizes.labels?.[relation.id] ?? [])
      .filter((l) => l.position === 'center')
      .map((l) => {
        const at = labelAt(l);
        return {
          position: 'center',
          x: round(at.x),
          y: round(at.y),
          width: l.width,
          height: l.height,
        };
      });
    edges[relation.id] = {
      id: relation.id,
      from: relation.from,
      to: relation.to,
      points: points.map((p) => ({ x: round(p.x), y: round(p.y) })),
      labels,
    };
  }

  const rects: Rect[] = [
    ...Object.values(nodes),
    ...Object.values(edges).flatMap((e) => [
      ...e.labels,
      ...e.points.map((p) => ({ ...p, width: 0, height: 0 })),
    ]),
  ];
  const maxX = Math.max(...rects.map((r) => r.x + r.width));
  const maxY = Math.max(...rects.map((r) => r.y + r.height));
  // Lanes first, then the nodes, in document order.
  const ordered: Record<string, PositionedNode> = {};
  for (const element of doc.elements)
    if (nodes[element.id]) ordered[element.id] = nodes[element.id]!;
  return {
    bounds: { x: 0, y: 0, width: round(maxX), height: round(maxY) },
    nodes: ordered,
    edges,
  };
}
