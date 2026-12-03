/**
 * A generated diagram for checking canvas speed: open the studio with `?stress=200`.
 * The diagram is a flowchart tree with the requested number of process boxes.
 */
import {
  writeDiagram,
  type FlowchartDocument,
  type FlowchartElement,
  type FlowchartRelation,
} from '@diagram/core';
import { memoryBackend, type WorkspaceBackend } from './backend.js';

export function stressDiagram(count: number): FlowchartDocument {
  const elements: FlowchartElement[] = [{ id: 'n0', kind: 'start', name: 'Inicio' }];
  const relations: FlowchartRelation[] = [];
  for (let i = 1; i < count; i++) {
    elements.push({ id: `n${i}`, kind: i % 7 === 0 ? 'decision' : 'process', name: `Paso ${i}` });
    relations.push({ id: `f${i}`, kind: 'flow', from: `n${Math.floor((i - 1) / 3)}`, to: `n${i}` });
  }
  return {
    version: 1,
    id: 'stress',
    type: 'flowchart',
    title: `Stress test: ${count} nodes`,
    elements,
    relations,
  };
}

export function stressWorkspace(count: number): WorkspaceBackend {
  return memoryBackend(
    'Stress test',
    { [`stress-${count}.diagram.yaml`]: writeDiagram(stressDiagram(count)) },
    { canWriteInPlace: false },
  );
}

/** The node count from `?stress=N` in the page address, if any. */
export function stressCountFromUrl(search: string): number | null {
  const value = Number(new URLSearchParams(search).get('stress'));
  return Number.isInteger(value) && value > 1 && value <= 2000 ? value : null;
}
