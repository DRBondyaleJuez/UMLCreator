// Benchmark: how long ELK takes for bigger diagrams. Run with `pnpm bench`.
// Vitest runs each case many times and prints operations per second.
import { bench, describe } from 'vitest';
import { layoutGraphInput, type LayoutInput } from './layout.js';

function tree(count: number): LayoutInput {
  const nodes = Array.from({ length: count }, (_, i) => ({ id: `n${i}`, width: 140, height: 60 }));
  const edges = nodes.slice(1).map((node, i) => ({
    id: `e${i}`,
    from: `n${Math.floor(i / 3)}`,
    to: node.id,
    labels: [{ position: 'center' as const, width: 40, height: 18 }],
  }));
  return { nodes, edges };
}

describe('layoutGraphInput', () => {
  const small = tree(20);
  const large = tree(200);
  bench('20 nodes', async () => {
    await layoutGraphInput(small);
  });
  bench('200 nodes', async () => {
    await layoutGraphInput(large);
  });
});
