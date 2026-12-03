/**
 * Auto-layout: decides where each box goes and how each line bends, using ELK's "layered"
 * algorithm. Layered layout puts boxes in rows (or columns) so most lines point the same way:
 * the natural look for flowcharts and class hierarchies.
 *
 * This package doesn't know fonts or shapes. The caller passes each box's size (the renderer
 * measures them from the theme), and gets back positions, sizes and routed lines. Boxes a person
 * moved by hand (`layout.pinned`) keep their stored position, and lines touching them are redrawn.
 */
import { DIAGRAM_TYPES, type DiagramDocument, type Point } from '@diagram/core';
import type { ElkExtendedEdge, ElkLabel, ElkNode, LayoutOptions } from 'elkjs/lib/elk-api.js';
import { elk } from './elk.js';
import { layoutLanes } from './lanes.js';
import { layoutMindmap, type MindmapLayout } from './mindmap.js';
import { layoutTimeline, type TimelineLayout } from './timeline.js';
import { layoutSequence, type SequenceLayout } from './sequence.js';

export type LayoutDirection = 'down' | 'right' | 'up' | 'left';

export interface Size {
  width: number;
  height: number;
  /** Containers only: room above the elements inside (title, folder tab, 3D top). */
  paddingTop?: number;
}

/** Where a line label sits: the middle, the `from` end (tail) or the `to` end (head). */
export type LabelPosition = 'center' | 'tail' | 'head';

export interface LabelSize extends Size {
  position: LabelPosition;
  /** The label's text, for debugging; sizes are what count. */
  text?: string;
}

/** Measured sizes for a document: one per element, and the labels of each relation. */
export interface LayoutSizes {
  elements: Readonly<Record<string, Size>>;
  labels?: Readonly<Record<string, readonly LabelSize[]>>;
}

export interface LayoutNodeInput extends Size {
  id: string;
  /** Id of the group node this node sits inside (nested groups arrive with phase 5 types). */
  parent?: string;
}

export interface LayoutEdgeInput {
  id: string;
  from: string;
  to: string;
  labels?: readonly LabelSize[];
}

/** A plain graph to lay out; `layoutGraph` builds one from a document. */
export interface LayoutInput {
  nodes: readonly LayoutNodeInput[];
  edges: readonly LayoutEdgeInput[];
  direction?: LayoutDirection;
  /** Top-left corners of hand-placed nodes. */
  pinned?: Readonly<Record<string, Point>>;
}

export interface Rect extends Point, Size {}

export interface PositionedNode extends Rect {
  id: string;
  pinned: boolean;
  parent?: string;
}

export interface PositionedLabel extends Rect {
  position: LabelPosition;
}

export interface RoutedEdge {
  id: string;
  from: string;
  to: string;
  /** The line from the `from` box border to the `to` box border, bends included. */
  points: Point[];
  labels: PositionedLabel[];
}

export interface LayoutResult {
  /** The area everything occupies. Coordinates are absolute, so it may not start at 0,0. */
  bounds: Rect;
  nodes: Record<string, PositionedNode>;
  edges: Record<string, RoutedEdge>;
  /** Sequence diagrams only: lifelines, activation bars, fragments, footers. */
  sequence?: SequenceLayout;
  /** Timelines only: the calendar axis, ticks and rows. */
  timeline?: TimelineLayout;
  /** Mind maps only: the tree's branches. */
  mindmap?: MindmapLayout;
}

const ELK_DIRECTION: Record<LayoutDirection, string> = {
  down: 'DOWN',
  right: 'RIGHT',
  up: 'UP',
  left: 'LEFT',
};

const ELK_LABEL_PLACEMENT: Record<LabelPosition, string> = {
  center: 'CENTER',
  tail: 'TAIL',
  head: 'HEAD',
};

/** Spacing in pixels, tuned for boxes about 120–240 px wide. */
export const LAYOUT_SPACING = {
  nodeNode: 40,
  betweenLayers: 64,
  edgeNode: 20,
  edgeEdge: 12,
  edgeLabel: 4,
  groupPadding: { top: 36, left: 16, bottom: 16, right: 16 },
} as const;

function rootOptions(direction: LayoutDirection): LayoutOptions {
  const s = LAYOUT_SPACING;
  return {
    'elk.algorithm': 'layered',
    'elk.direction': ELK_DIRECTION[direction],
    'elk.randomSeed': '1',
    'elk.edgeRouting': 'ORTHOGONAL',
    'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
    // Keep the order of the file where the algorithm has a free choice: predictable layouts.
    'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
    // Only real loops are broken, and in a loop the line that goes back to an earlier element of
    // the file is drawn against the flow ("No" back to an earlier step). Plain MODEL_ORDER would
    // also reverse loop-free lines that point to earlier elements (dependencies listed first).
    'elk.layered.cycleBreaking.strategy': 'GREEDY_MODEL_ORDER',
    'elk.spacing.nodeNode': String(s.nodeNode),
    'elk.layered.spacing.nodeNodeBetweenLayers': String(s.betweenLayers),
    'elk.spacing.edgeNode': String(s.edgeNode),
    'elk.layered.spacing.edgeNodeBetweenLayers': String(s.edgeNode),
    'elk.spacing.edgeEdge': String(s.edgeEdge),
    'elk.spacing.edgeLabel': String(s.edgeLabel),
    'elk.padding': '[top=0,left=0,bottom=0,right=0]',
  };
}

/**
 * Lays out any diagram: graph types with ELK, the others with their own layout (task 5.2 onward).
 * This is what the renderer, the CLI and the studio call.
 */
export async function layoutDiagram(
  doc: DiagramDocument,
  sizes: LayoutSizes,
): Promise<LayoutResult> {
  switch (DIAGRAM_TYPES[doc.type].layout) {
    case 'sequence':
      return layoutSequence(doc, sizes);
    case 'lanes':
      return layoutLanes(doc, sizes);
    case 'timeline':
      return layoutTimeline(doc, sizes);
    case 'mindmap':
      return layoutMindmap(doc, sizes);
    default:
      return layoutGraph(doc, sizes);
  }
}

/** Lays out a diagram document as a graph (ELK), with the given measured sizes. */
export async function layoutGraph(doc: DiagramDocument, sizes: LayoutSizes): Promise<LayoutResult> {
  const nodes = doc.elements.map((element) => {
    const size = sizes.elements[element.id];
    if (!size) throw new Error(`No size given for element '${element.id}'.`);
    const parent = 'parent' in element ? element.parent : undefined;
    return { id: element.id, ...size, ...(parent ? { parent } : {}) };
  });
  const edges = doc.relations.map((relation) => ({
    id: relation.id,
    from: relation.from,
    to: relation.to,
    labels: sizes.labels?.[relation.id] ?? [],
  }));
  return layoutGraphInput({
    nodes,
    edges,
    direction: doc.layout?.direction ?? DIAGRAM_TYPES[doc.type].defaultDirection,
    pinned: doc.layout?.pinned,
  });
}

/** Lays out a plain graph. Same input, same output, every time. */
export async function layoutGraphInput(input: LayoutInput): Promise<LayoutResult> {
  const nodeIds = new Set(input.nodes.map((n) => n.id));
  const childrenOf = new Map<string | undefined, LayoutNodeInput[]>();
  for (const node of input.nodes) {
    const parent = node.parent && nodeIds.has(node.parent) ? node.parent : undefined;
    childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), node]);
  }
  const groupPadding = LAYOUT_SPACING.groupPadding;
  const toElkNode = (node: LayoutNodeInput): ElkNode => {
    const children = childrenOf.get(node.id);
    return {
      id: node.id,
      width: node.width,
      height: node.height,
      ...(children
        ? {
            children: children.map(toElkNode),
            layoutOptions: {
              'elk.padding': `[top=${node.paddingTop ?? groupPadding.top},left=${groupPadding.left},bottom=${groupPadding.bottom},right=${groupPadding.right}]`,
              'elk.nodeSize.minimum': `(${node.width},${node.height})`,
              'elk.nodeSize.constraints': 'MINIMUM_SIZE',
            },
          }
        : {}),
    };
  };
  const edges = input.edges.filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to));

  // ELK wants each line inside the lowest container that holds both its ends, and reports its
  // points relative to that container; node positions are relative to their parent.
  const parentOf = new Map(
    input.nodes.map(
      (n) => [n.id, n.parent && nodeIds.has(n.parent) ? n.parent : undefined] as const,
    ),
  );
  const ancestors = (id: string): string[] => {
    const chain: string[] = [];
    let current = parentOf.get(id);
    while (current && !chain.includes(current)) {
      chain.push(current);
      current = parentOf.get(current);
    }
    return chain;
  };
  const containerOf = (edge: LayoutEdgeInput): string | undefined => {
    const fromChain = [edge.from, ...ancestors(edge.from)];
    const toChain = [edge.to, ...ancestors(edge.to)];
    // A line between a container and something inside it belongs to that container.
    if (toChain.includes(edge.from)) return edge.from;
    if (fromChain.includes(edge.to)) return edge.to;
    return ancestors(edge.from).find((id) => toChain.includes(id));
  };
  const toElkEdge = (edge: LayoutEdgeInput): ElkExtendedEdge => ({
    id: edge.id,
    sources: [edge.from],
    targets: [edge.to],
    labels: (edge.labels ?? []).map(
      (label, i): ElkLabel => ({
        id: `${edge.id}__label${i}`,
        // ELK skips labels without text; the text itself doesn't affect the layout.
        text: label.text ?? 'label',
        width: label.width,
        height: label.height,
        layoutOptions: { 'elk.edgeLabels.placement': ELK_LABEL_PLACEMENT[label.position] },
      }),
    ),
  });
  const edgesIn = new Map<string | undefined, LayoutEdgeInput[]>();
  for (const edge of edges) {
    const container = containerOf(edge);
    edgesIn.set(container, [...(edgesIn.get(container) ?? []), edge]);
  }
  const withEdges = (node: ElkNode): ElkNode => ({
    ...node,
    ...(node.children ? { children: node.children.map(withEdges) } : {}),
    ...(edgesIn.has(node.id) ? { edges: edgesIn.get(node.id)!.map(toElkEdge) } : {}),
  });
  const graph: ElkNode = {
    id: '__root',
    layoutOptions: rootOptions(input.direction ?? 'down'),
    children: (childrenOf.get(undefined) ?? []).map(toElkNode).map(withEdges),
    edges: (edgesIn.get(undefined) ?? []).map(toElkEdge),
  };

  const laidOut = await elk().layout(graph);

  // Collect absolute node rectangles and lines, adding up container offsets.
  const nodes: Record<string, PositionedNode> = {};
  const elkEdges = new Map<string, { edge: ElkExtendedEdge; dx: number; dy: number }>();
  const visit = (elkNode: ElkNode, dx: number, dy: number) => {
    for (const edge of elkNode.edges ?? []) elkEdges.set(edge.id, { edge, dx, dy });
    for (const child of elkNode.children ?? []) {
      const x = dx + (child.x ?? 0);
      const y = dy + (child.y ?? 0);
      const parent = parentOf.get(child.id);
      nodes[child.id] = {
        id: child.id,
        x: round(x),
        y: round(y),
        width: round(child.width ?? 0),
        height: round(child.height ?? 0),
        pinned: false,
        ...(parent ? { parent } : {}),
      };
      visit(child, x, y);
    }
  };
  visit(laidOut, 0, 0);
  // Report nodes in input order, not in ELK's tree order.
  const orderedNodes: Record<string, PositionedNode> = {};
  for (const node of input.nodes) orderedNodes[node.id] = nodes[node.id]!;

  const routed: Record<string, RoutedEdge> = {};
  for (const edge of edges) {
    const { edge: elkEdge, dx, dy } = elkEdges.get(edge.id)!;
    const section = elkEdge.sections?.[0];
    const shift = (p: Point) => roundPoint({ x: p.x + dx, y: p.y + dy });
    const points = section
      ? [section.startPoint, ...(section.bendPoints ?? []), section.endPoint].map(shift)
      : [];
    routed[edge.id] = {
      id: edge.id,
      from: edge.from,
      to: edge.to,
      points,
      labels: (elkEdge.labels ?? []).map((label, i) => ({
        position: edge.labels![i]!.position,
        x: round((label.x ?? 0) + dx),
        y: round((label.y ?? 0) + dy),
        width: round(label.width ?? 0),
        height: round(label.height ?? 0),
      })),
    };
  }
  applyPins(orderedNodes, routed, input);
  return { bounds: boundsOf(orderedNodes, routed), nodes: orderedNodes, edges: routed };
}

/** Moves pinned nodes (and anything inside them) to their stored place; redraws their lines. */
function applyPins(
  nodes: Record<string, PositionedNode>,
  edges: Record<string, RoutedEdge>,
  input: LayoutInput,
): void {
  const pinned = input.pinned ?? {};
  const moved = new Set<string>();
  for (const [id, point] of Object.entries(pinned)) {
    const node = nodes[id];
    if (!node) continue; // a stale pin; validation reports it
    const dx = round(point.x - node.x);
    const dy = round(point.y - node.y);
    node.pinned = true;
    for (const target of [node, ...descendants(nodes, id)]) {
      target.x = round(target.x + dx);
      target.y = round(target.y + dy);
      moved.add(target.id);
    }
  }
  if (moved.size === 0) return;
  for (const edge of Object.values(edges)) {
    if (!moved.has(edge.from) && !moved.has(edge.to)) continue;
    edges[edge.id] = straightEdge(edge, nodes[edge.from]!, nodes[edge.to]!);
  }
}

function descendants(nodes: Record<string, PositionedNode>, id: string): PositionedNode[] {
  const direct = Object.values(nodes).filter((n) => n.parent === id);
  return direct.flatMap((child) => [child, ...descendants(nodes, child.id)]);
}

/**
 * `edge` redrawn as a straight line between the borders of two boxes, with its labels moved
 * beside the new line. Used for pinned boxes, and by the studio while a box is being dragged.
 */
export function straightEdge(edge: RoutedEdge, from: Rect, to: Rect): RoutedEdge {
  const a = center(from);
  const b = center(to);
  const start = edgeOfRect(from, a, b);
  const end = edgeOfRect(to, b, a);
  const points = [roundPoint(start), roundPoint(end)];
  const length = Math.hypot(end.x - start.x, end.y - start.y) || 1;
  const dir = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
  const labels = edge.labels.map((label) => {
    // How far a label's centre must sit from the line so no corner of its box touches it.
    const clearance = (Math.abs(dir.y) * label.width + Math.abs(dir.x) * label.height) / 2 + 4;
    // How far along the line to go so the label also clears the box it starts or ends at.
    const along = (Math.abs(dir.x) * label.width + Math.abs(dir.y) * label.height) / 2 + 6;
    const anchor =
      label.position === 'center'
        ? { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
        : label.position === 'tail'
          ? offset(start, dir, along)
          : offset(end, dir, -along);
    // Put end labels on the side of the line away from their box's centre.
    const near = label.position === 'head' ? center(to) : center(from);
    let normal = { x: -dir.y, y: dir.x };
    if (normal.x * (anchor.x - near.x) + normal.y * (anchor.y - near.y) < 0) {
      normal = { x: -normal.x, y: -normal.y };
    }
    const side = offset(anchor, normal, clearance);
    return {
      ...label,
      x: round(side.x - label.width / 2),
      y: round(side.y - label.height / 2),
    };
  });
  return { ...edge, points, labels };
}

function center(rect: Rect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

function offset(point: Point, dir: Point, distance: number): Point {
  return { x: point.x + dir.x * distance, y: point.y + dir.y * distance };
}

/** Where the segment from `inside` (the rect's centre) towards `toward` leaves the rect. */
function edgeOfRect(rect: Rect, inside: Point, toward: Point): Point {
  const dx = toward.x - inside.x;
  const dy = toward.y - inside.y;
  if (dx === 0 && dy === 0) return inside;
  const sx = dx === 0 ? Infinity : rect.width / 2 / Math.abs(dx);
  const sy = dy === 0 ? Infinity : rect.height / 2 / Math.abs(dy);
  const s = Math.min(sx, sy, 1);
  return { x: inside.x + dx * s, y: inside.y + dy * s };
}

function boundsOf(nodes: Record<string, PositionedNode>, edges: Record<string, RoutedEdge>): Rect {
  const rects: Rect[] = [
    ...Object.values(nodes),
    ...Object.values(edges).flatMap((e) => [
      ...e.labels,
      ...e.points.map((p) => ({ ...p, width: 0, height: 0 })),
    ]),
  ];
  if (rects.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  const minX = Math.min(...rects.map((r) => r.x));
  const minY = Math.min(...rects.map((r) => r.y));
  const maxX = Math.max(...rects.map((r) => r.x + r.width));
  const maxY = Math.max(...rects.map((r) => r.y + r.height));
  return { x: round(minX), y: round(minY), width: round(maxX - minX), height: round(maxY - minY) };
}

function round(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function roundPoint(point: Point): Point {
  return { x: round(point.x), y: round(point.y) };
}
