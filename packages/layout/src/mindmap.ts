/**
 * Mind map layout: the root in the middle, its topics branching left and right (the first half to
 * the right, the rest to the left, in file order), each topic's own topics further out. Every
 * subtree gets the height it needs, so nothing overlaps however deep the map grows.
 */
import type { DiagramDocument, Point } from '@diagram/core';
import {
  straightEdge,
  type LayoutResult,
  type LayoutSizes,
  type PositionedNode,
  type Rect,
  type RoutedEdge,
} from './layout.js';

export interface MindmapLayout {
  /** The tree's branches, from a topic to each of its subtopics. */
  branches: { from: string; to: string; points: [Point, Point]; depth: number }[];
}

export const MINDMAP_SPACING = { levelGap: 56, siblingGap: 14 } as const;

const round = (value: number) => {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
};

export function layoutMindmap(doc: DiagramDocument, sizes: LayoutSizes): LayoutResult {
  const s = MINDMAP_SPACING;
  const elements = doc.elements as (DiagramDocument['elements'][number] & { parent?: string })[];
  const size = (id: string) => sizes.elements[id] ?? { width: 100, height: 36 };
  const childrenOf = (id: string) => elements.filter((e) => e.parent === id).map((e) => e.id);
  const root = elements.find((e) => e.kind === 'root') ?? elements[0];
  const nodes: Record<string, PositionedNode> = {};
  const branches: MindmapLayout['branches'] = [];
  if (!root) {
    return { bounds: { x: 0, y: 0, width: 0, height: 0 }, nodes, edges: {}, mindmap: { branches } };
  }

  const heightCache = new Map<string, number>();
  const subtreeHeight = (id: string, seen = new Set<string>()): number => {
    if (heightCache.has(id)) return heightCache.get(id)!;
    if (seen.has(id)) return size(id).height; // a loop; validation reports it
    seen.add(id);
    const kids = childrenOf(id);
    const kidsHeight =
      kids.reduce((sum, kid) => sum + subtreeHeight(kid, seen), 0) +
      s.siblingGap * Math.max(kids.length - 1, 0);
    const height = Math.max(size(id).height, kidsHeight);
    heightCache.set(id, height);
    return height;
  };

  const place = (
    id: string,
    side: 1 | -1,
    edgeX: number,
    centerY: number,
    depth: number,
    seen: Set<string>,
  ) => {
    if (seen.has(id)) return;
    seen.add(id);
    const { width, height } = size(id);
    const x = side === 1 ? edgeX : edgeX - width;
    nodes[id] = { id, x: round(x), y: round(centerY - height / 2), width, height, pinned: false };
    layoutChildren(id, childrenOf(id), side, depth, seen);
  };

  const layoutChildren = (
    id: string,
    kids: string[],
    side: 1 | -1,
    depth: number,
    seen: Set<string>,
  ) => {
    const parent = nodes[id]!;
    const total =
      kids.reduce((sum, kid) => sum + subtreeHeight(kid), 0) +
      s.siblingGap * Math.max(kids.length - 1, 0);
    let y = parent.y + parent.height / 2 - total / 2;
    const edgeX = side === 1 ? parent.x + parent.width + s.levelGap : parent.x - s.levelGap;
    for (const kid of kids) {
      const height = subtreeHeight(kid);
      place(kid, side, edgeX, y + height / 2, depth + 1, seen);
      const child = nodes[kid];
      if (child) {
        branches.push({
          from: id,
          to: kid,
          depth: depth + 1,
          points: [
            {
              x: round(side === 1 ? parent.x + parent.width : parent.x),
              y: round(parent.y + parent.height / 2),
            },
            {
              x: round(side === 1 ? child.x : child.x + child.width),
              y: round(child.y + child.height / 2),
            },
          ],
        });
      }
      y += height + s.siblingGap;
    }
  };

  const { width, height } = size(root.id);
  nodes[root.id] = {
    id: root.id,
    x: round(-width / 2),
    y: round(-height / 2),
    width,
    height,
    pinned: false,
  };
  const top = childrenOf(root.id);
  const half = Math.ceil(top.length / 2);
  const seen = new Set([root.id]);
  layoutChildren(root.id, top.slice(0, half), 1, 0, seen);
  layoutChildren(root.id, top.slice(half), -1, 0, seen);

  // Cross-links (relations) are straight lines between the two topics.
  const edges: Record<string, RoutedEdge> = {};
  for (const relation of doc.relations) {
    const a = nodes[relation.from];
    const b = nodes[relation.to];
    if (!a || !b) continue;
    const labels = (sizes.labels?.[relation.id] ?? []).map((l) => ({ ...l, x: 0, y: 0 }));
    edges[relation.id] = straightEdge(
      { id: relation.id, from: relation.from, to: relation.to, points: [], labels },
      a,
      b,
    );
  }

  const ordered: Record<string, PositionedNode> = {};
  for (const element of elements) if (nodes[element.id]) ordered[element.id] = nodes[element.id]!;
  const rects: Rect[] = Object.values(nodes);
  const minX = Math.min(...rects.map((r) => r.x));
  const minY = Math.min(...rects.map((r) => r.y));
  const maxX = Math.max(...rects.map((r) => r.x + r.width));
  const maxY = Math.max(...rects.map((r) => r.y + r.height));
  return {
    bounds: {
      x: round(minX),
      y: round(minY),
      width: round(maxX - minX),
      height: round(maxY - minY),
    },
    nodes: ordered,
    edges,
    mindmap: { branches },
  };
}
