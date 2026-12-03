import type { DiagramDocument } from '@diagram/core';
import { describe, expect, it } from 'vitest';
import { layoutGraph, layoutGraphInput, type LayoutResult, type Rect } from './layout.js';

const box = { width: 120, height: 40 };

const chain: DiagramDocument = {
  version: 1,
  id: 'cadena',
  type: 'flowchart',
  title: 'Cadena',
  elements: [
    { id: 'inicio', kind: 'start', name: 'Inicio' },
    { id: 'paso', kind: 'process', name: 'Paso' },
    { id: 'pregunta', kind: 'decision', name: '¿Listo?' },
    { id: 'fin', kind: 'end', name: 'Fin' },
  ],
  relations: [
    { id: 'f1', kind: 'flow', from: 'inicio', to: 'paso' },
    { id: 'f2', kind: 'flow', from: 'paso', to: 'pregunta' },
    { id: 'f3', kind: 'flow', from: 'pregunta', to: 'fin', label: 'Sí' },
    { id: 'f4', kind: 'flow', from: 'pregunta', to: 'paso', label: 'No' },
  ],
};

const sizes = {
  elements: Object.fromEntries(chain.elements.map((e) => [e.id, box])),
  labels: {
    f3: [{ position: 'center' as const, width: 24, height: 18 }],
    f4: [{ position: 'center' as const, width: 24, height: 18 }],
  },
};

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function onBorder(point: { x: number; y: number }, rect: Rect): boolean {
  const eps = 0.5;
  const inX = point.x >= rect.x - eps && point.x <= rect.x + rect.width + eps;
  const inY = point.y >= rect.y - eps && point.y <= rect.y + rect.height + eps;
  const onVertical =
    Math.abs(point.x - rect.x) <= eps || Math.abs(point.x - (rect.x + rect.width)) <= eps;
  const onHorizontal =
    Math.abs(point.y - rect.y) <= eps || Math.abs(point.y - (rect.y + rect.height)) <= eps;
  return inX && inY && (onVertical || onHorizontal);
}

describe('layoutGraph', () => {
  it('places every element once, with the given size, without overlaps', async () => {
    const result = await layoutGraph(chain, sizes);
    const nodes = Object.values(result.nodes);
    expect(Object.keys(result.nodes)).toEqual(['inicio', 'paso', 'pregunta', 'fin']);
    for (const node of nodes) expect(node).toMatchObject(box);
    for (let i = 0; i < nodes.length; i++)
      for (let j = i + 1; j < nodes.length; j++) expect(overlaps(nodes[i]!, nodes[j]!)).toBe(false);
  });

  it('flows top to bottom by default and left to right when asked', async () => {
    const down = await layoutGraph(chain, sizes);
    expect(down.nodes.paso!.y).toBeGreaterThan(down.nodes.inicio!.y);
    // The "No" loop back to `paso` must not push `pregunta` above it.
    expect(down.nodes.pregunta!.y).toBeGreaterThan(down.nodes.paso!.y);
    expect(down.nodes.fin!.y).toBeGreaterThan(down.nodes.pregunta!.y);

    const right = await layoutGraph({ ...chain, layout: { direction: 'right' } }, sizes);
    expect(right.nodes.paso!.x).toBeGreaterThan(right.nodes.inicio!.x);
  });

  it('keeps lines flowing one way when targets are listed before their sources (no loop)', async () => {
    // Like package dependencies listed alphabetically: `cli` uses `core`, which comes later,
    // and `server` uses `cli`, which comes earlier. Nothing loops, so every line points right.
    const result = await layoutGraphInput({
      direction: 'right',
      nodes: ['cli', 'core', 'layout', 'server'].map((id) => ({ id, ...box })),
      edges: [
        { id: 'cli-core', from: 'cli', to: 'core' },
        { id: 'cli-layout', from: 'cli', to: 'layout' },
        { id: 'layout-core', from: 'layout', to: 'core' },
        { id: 'server-cli', from: 'server', to: 'cli' },
        { id: 'server-core', from: 'server', to: 'core' },
      ],
    });
    for (const edge of Object.values(result.edges)) {
      expect(result.nodes[edge.to]!.x).toBeGreaterThan(result.nodes[edge.from]!.x);
    }
  });

  it('routes every line from border to border with right-angle bends', async () => {
    const result = await layoutGraph(chain, sizes);
    for (const edge of Object.values(result.edges)) {
      expect(edge.points.length).toBeGreaterThanOrEqual(2);
      expect(onBorder(edge.points[0]!, result.nodes[edge.from]!)).toBe(true);
      expect(onBorder(edge.points.at(-1)!, result.nodes[edge.to]!)).toBe(true);
      for (let i = 1; i < edge.points.length; i++) {
        const [a, b] = [edge.points[i - 1]!, edge.points[i]!];
        expect(a.x === b.x || a.y === b.y).toBe(true);
      }
    }
  });

  it('positions edge labels without covering boxes', async () => {
    const result = await layoutGraph(chain, sizes);
    for (const id of ['f3', 'f4']) {
      const [label] = result.edges[id]!.labels;
      expect(label).toMatchObject({ position: 'center', width: 24, height: 18 });
      for (const node of Object.values(result.nodes)) expect(overlaps(label!, node)).toBe(false);
    }
  });

  it('gives the same result every time', async () => {
    const first = await layoutGraph(chain, sizes);
    const second = await layoutGraph(structuredClone(chain), structuredClone(sizes));
    expect(second).toEqual(first);
  });

  it('keeps pinned nodes exactly where they were put and redraws their lines', async () => {
    const pinned = { ...chain, layout: { pinned: { fin: { x: 600, y: -50 } } } };
    const result = await layoutGraph(pinned, sizes);
    expect(result.nodes.fin).toMatchObject({ x: 600, y: -50, pinned: true });
    expect(result.nodes.paso!.pinned).toBe(false);
    const f3 = result.edges.f3!;
    expect(f3.points).toHaveLength(2);
    expect(onBorder(f3.points[0]!, result.nodes.pregunta!)).toBe(true);
    expect(onBorder(f3.points[1]!, result.nodes.fin!)).toBe(true);
    expect(result.bounds.y).toBe(-50);
    expect(result.bounds.x + result.bounds.width).toBe(720);
  });

  it('ignores pins for elements that no longer exist', async () => {
    const stale = { ...chain, layout: { pinned: { borrado: { x: 1, y: 1 } } } };
    expect(await layoutGraph(stale, sizes)).toEqual(await layoutGraph(chain, sizes));
  });

  it('reports a missing size clearly', async () => {
    await expect(layoutGraph(chain, { elements: {} })).rejects.toThrow(/inicio/);
  });

  it('handles an empty diagram', async () => {
    const result = await layoutGraph({ ...chain, elements: [], relations: [] }, { elements: {} });
    expect(result).toEqual({ bounds: { x: 0, y: 0, width: 0, height: 0 }, nodes: {}, edges: {} });
  });
});

describe('layoutGraphInput', () => {
  it('places head and tail labels near their ends', async () => {
    const result = await layoutGraphInput({
      nodes: [
        { id: 'a', ...box },
        { id: 'b', ...box },
      ],
      edges: [
        {
          id: 'ab',
          from: 'a',
          to: 'b',
          labels: [
            { position: 'tail', width: 10, height: 14 },
            { position: 'head', width: 22, height: 14 },
          ],
        },
      ],
    });
    const { a, b } = result.nodes;
    const [tail, head] = result.edges.ab!.labels;
    const distance = (label: Rect, node: Rect) =>
      Math.abs(label.y + label.height / 2 - (node.y + node.height / 2));
    expect(distance(tail!, a!)).toBeLessThan(distance(tail!, b!));
    expect(distance(head!, b!)).toBeLessThan(distance(head!, a!));
  });

  it('nests children inside their group, in absolute coordinates', async () => {
    const result: LayoutResult = await layoutGraphInput({
      nodes: [
        { id: 'grupo', width: 60, height: 60 },
        { id: 'a', ...box, parent: 'grupo' },
        { id: 'b', ...box, parent: 'grupo' },
        { id: 'c', ...box },
      ],
      edges: [
        { id: 'ab', from: 'a', to: 'b' },
        { id: 'bc', from: 'b', to: 'c' },
      ],
    });
    const group = result.nodes.grupo!;
    for (const id of ['a', 'b']) {
      const child = result.nodes[id]!;
      expect(child.parent).toBe('grupo');
      expect(child.x).toBeGreaterThanOrEqual(group.x);
      expect(child.y).toBeGreaterThanOrEqual(group.y);
      expect(child.x + child.width).toBeLessThanOrEqual(group.x + group.width);
      expect(child.y + child.height).toBeLessThanOrEqual(group.y + group.height);
    }
    expect(overlaps(group, result.nodes.c!)).toBe(false);
    const bc = result.edges.bc!;
    expect(onBorder(bc.points[0]!, result.nodes.b!)).toBe(true);
    expect(onBorder(bc.points.at(-1)!, result.nodes.c!)).toBe(true);
  });

  it('gives absolute positions for nested boxes and lines when the group is not at the origin', async () => {
    const result = await layoutGraphInput({
      direction: 'right',
      nodes: [
        { id: 'fuera', ...box },
        { id: 'grupo', width: 60, height: 60 },
        { id: 'sub', width: 60, height: 60, parent: 'grupo' },
        { id: 'a', ...box, parent: 'sub' },
        { id: 'b', ...box, parent: 'sub' },
      ],
      edges: [
        { id: 'in-a', from: 'fuera', to: 'a' },
        { id: 'ab', from: 'a', to: 'b' },
      ],
    });
    const { grupo, sub, a, b } = result.nodes;
    expect(grupo!.x).toBeGreaterThan(0);
    const inside = (inner: Rect, outer: Rect) =>
      inner.x >= outer.x &&
      inner.y >= outer.y &&
      inner.x + inner.width <= outer.x + outer.width &&
      inner.y + inner.height <= outer.y + outer.height;
    expect(inside(sub!, grupo!)).toBe(true);
    expect(inside(a!, sub!)).toBe(true);
    expect(inside(b!, sub!)).toBe(true);
    // Lines inside a nested group, and lines crossing into it, end on the right boxes.
    expect(onBorder(result.edges.ab!.points[0]!, a!)).toBe(true);
    expect(onBorder(result.edges.ab!.points.at(-1)!, b!)).toBe(true);
    expect(onBorder(result.edges['in-a']!.points.at(-1)!, a!)).toBe(true);
  });

  it('moves a pinned group together with its children', async () => {
    const input = {
      nodes: [
        { id: 'grupo', width: 60, height: 60 },
        { id: 'a', ...box, parent: 'grupo' },
      ],
      edges: [],
    };
    const free = await layoutGraphInput(input);
    const pinned = await layoutGraphInput({ ...input, pinned: { grupo: { x: 500, y: 400 } } });
    const dx = 500 - free.nodes.grupo!.x;
    expect(pinned.nodes.a!.x).toBeCloseTo(free.nodes.a!.x + dx, 5);
  });

  it('lays out 200 nodes in reasonable time', async () => {
    const nodes = Array.from({ length: 200 }, (_, i) => ({ id: `n${i}`, ...box }));
    const edges = nodes.slice(1).map((n, i) => ({
      id: `e${i}`,
      from: `n${Math.floor(i / 3)}`,
      to: n.id,
    }));
    const started = performance.now();
    const result = await layoutGraphInput({ nodes, edges });
    expect(Object.keys(result.nodes)).toHaveLength(200);
    expect(performance.now() - started).toBeLessThan(10_000);
  }, 20_000);
});
