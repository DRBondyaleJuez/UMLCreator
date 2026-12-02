/**
 * Registry of diagram types: for each `type`, its element kinds, relation kinds and schemas.
 *
 * Code that must handle "any diagram type" (validation, edit operations, the CLI's `types`
 * command, the studio palette) reads this table instead of hard-coding type names.
 */
import type { z } from 'zod';
import {
  CLASS_ELEMENT_KINDS,
  CLASS_RELATION_KINDS,
  ClassDocumentSchema,
  ClassElementSchema,
  ClassRelationSchema,
  FLOWCHART_ELEMENT_KINDS,
  FLOWCHART_RELATION_KINDS,
  FlowchartDocumentSchema,
  FlowchartElementSchema,
  FlowchartRelationSchema,
  type DiagramType,
} from './schema.js';

export interface DiagramTypeInfo {
  type: DiagramType;
  label: string;
  description: string;
  elementKinds: readonly string[];
  relationKinds: readonly string[];
  documentSchema: z.ZodTypeAny;
  elementSchema: z.ZodTypeAny;
  relationSchema: z.ZodTypeAny;
}

export const DIAGRAM_TYPES: Record<DiagramType, DiagramTypeInfo> = {
  flowchart: {
    type: 'flowchart',
    label: 'Flowchart',
    description: 'A process as steps and decisions connected by flows.',
    elementKinds: FLOWCHART_ELEMENT_KINDS,
    relationKinds: FLOWCHART_RELATION_KINDS,
    documentSchema: FlowchartDocumentSchema,
    elementSchema: FlowchartElementSchema,
    relationSchema: FlowchartRelationSchema,
  },
  class: {
    type: 'class',
    label: 'Class diagram',
    description: 'UML classes with attributes and methods, and how they relate.',
    elementKinds: CLASS_ELEMENT_KINDS,
    relationKinds: CLASS_RELATION_KINDS,
    documentSchema: ClassDocumentSchema,
    elementSchema: ClassElementSchema,
    relationSchema: ClassRelationSchema,
  },
};

export const DIAGRAM_TYPE_NAMES = Object.keys(DIAGRAM_TYPES) as DiagramType[];

export function isDiagramType(value: unknown): value is DiagramType {
  return typeof value === 'string' && Object.hasOwn(DIAGRAM_TYPES, value);
}
