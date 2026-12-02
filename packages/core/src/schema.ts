/**
 * The diagram document schema: the single definition of what a valid *.diagram.yaml file contains.
 *
 * Everything else derives from it: TypeScript types (z.infer), the published JSON Schema
 * (task 1.5), CLI and MCP input validation, and the studio's inspector forms.
 *
 * Objects are `.strict()`: an unknown field such as `atributes` is an error, not silently ignored,
 * so typos by humans and agents are caught early.
 */
import { z } from 'zod';

/** Version of the diagram file format this code reads and writes. */
export const SCHEMA_VERSION = 1;

/** Stable, human-readable ids: lowercase ASCII words joined by single hyphens, e.g. `item-pedido`. */
export const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** UML multiplicity: `1`, `*`, `0..1`, `1..*`, `2..5`. */
export const MULTIPLICITY_PATTERN = /^(?:\*|\d+)(?:\.\.(?:\*|\d+))?$/;

export const IdSchema = z
  .string()
  .regex(ID_PATTERN, { message: 'must be lowercase kebab-case (e.g. "item-pedido")' });

/** References use a looser check so a typo reports "unknown id" (with a suggestion) instead. */
const RefSchema = z.string().min(1);

const TextSchema = z.string().min(1, { message: 'must not be empty' });

// ---------------------------------------------------------------------------------------------
// Shared parts
// ---------------------------------------------------------------------------------------------

export const PointSchema = z.object({ x: z.number().finite(), y: z.number().finite() }).strict();

export const StyleSchema = z
  .object({
    theme: z.string().min(1).optional(),
    legend: z.boolean().optional(),
  })
  .strict();

export const LAYOUT_ENGINES = ['elk-layered'] as const;
export const LAYOUT_DIRECTIONS = ['down', 'right', 'up', 'left'] as const;

export const LayoutSchema = z
  .object({
    engine: z.enum(LAYOUT_ENGINES).optional(),
    direction: z.enum(LAYOUT_DIRECTIONS).optional(),
    /** Only the boxes a human moved by hand; auto-layout places the rest. */
    pinned: z.record(z.string(), PointSchema).optional(),
  })
  .strict();

/** One frame of an optional storyboard: what to show, hide and highlight, in order. */
export const StepSchema = z
  .object({
    show: z.array(RefSchema).optional(),
    hide: z.array(RefSchema).optional(),
    highlight: z.array(RefSchema).optional(),
    note: z.string().optional(),
  })
  .strict();

const baseDocumentFields = {
  /** Path or URL of the JSON Schema, so editors can autocomplete and validate the file. */
  $schema: z.string().optional(),
  version: z.literal(SCHEMA_VERSION),
  id: IdSchema,
  title: TextSchema,
  description: z.string().optional(),
  style: StyleSchema.optional(),
  layout: LayoutSchema.optional(),
  steps: z.array(StepSchema).optional(),
};

// ---------------------------------------------------------------------------------------------
// Flowchart
// ---------------------------------------------------------------------------------------------

export const FLOWCHART_ELEMENT_KINDS = ['start', 'end', 'process', 'decision', 'io'] as const;
export const FLOWCHART_RELATION_KINDS = ['flow'] as const;

export const FlowchartElementSchema = z
  .object({
    id: IdSchema,
    kind: z.enum(FLOWCHART_ELEMENT_KINDS),
    name: TextSchema,
    description: z.string().optional(),
  })
  .strict();

export const FlowchartRelationSchema = z
  .object({
    id: IdSchema,
    kind: z.enum(FLOWCHART_RELATION_KINDS),
    from: RefSchema,
    to: RefSchema,
    /** Branch label on edges leaving a decision, e.g. "Sí" / "No". */
    label: z.string().optional(),
    description: z.string().optional(),
  })
  .strict();

export const FlowchartDocumentSchema = z
  .object({
    ...baseDocumentFields,
    type: z.literal('flowchart'),
    elements: z.array(FlowchartElementSchema),
    relations: z.array(FlowchartRelationSchema),
  })
  .strict();

// ---------------------------------------------------------------------------------------------
// Class diagram
// ---------------------------------------------------------------------------------------------

export const CLASS_ELEMENT_KINDS = ['class', 'abstract', 'interface', 'enum'] as const;
export const CLASS_RELATION_KINDS = [
  'association',
  'aggregation',
  'composition',
  'inheritance',
  'realization',
  'dependency',
] as const;

export const ClassElementSchema = z
  .object({
    id: IdSchema,
    kind: z.enum(CLASS_ELEMENT_KINDS),
    name: TextSchema,
    stereotype: z.string().optional(),
    description: z.string().optional(),
    /** Free-form UML text, e.g. "+nombre: String". Enum values go here too. */
    attributes: z.array(z.string()).optional(),
    /** Free-form UML text, e.g. "+calcularTotal(): Double". */
    methods: z.array(z.string()).optional(),
  })
  .strict();

export const MultiplicitySchema = z
  .object({
    from: z
      .string()
      .regex(MULTIPLICITY_PATTERN, { message: 'must look like 1, *, 0..1 or 1..*' })
      .optional(),
    to: z
      .string()
      .regex(MULTIPLICITY_PATTERN, { message: 'must look like 1, *, 0..1 or 1..*' })
      .optional(),
  })
  .strict();

export const ClassRelationSchema = z
  .object({
    id: IdSchema,
    kind: z.enum(CLASS_RELATION_KINDS),
    from: RefSchema,
    to: RefSchema,
    label: z.string().optional(),
    multiplicity: MultiplicitySchema.optional(),
    description: z.string().optional(),
  })
  .strict();

export const ClassDocumentSchema = z
  .object({
    ...baseDocumentFields,
    type: z.literal('class'),
    elements: z.array(ClassElementSchema),
    relations: z.array(ClassRelationSchema),
  })
  .strict();

// ---------------------------------------------------------------------------------------------
// The document
// ---------------------------------------------------------------------------------------------

/** Any diagram document. `type` decides which element and relation kinds are allowed. */
export const DiagramDocumentSchema = z.discriminatedUnion('type', [
  FlowchartDocumentSchema,
  ClassDocumentSchema,
]);

export type Point = z.infer<typeof PointSchema>;
export type Style = z.infer<typeof StyleSchema>;
export type Layout = z.infer<typeof LayoutSchema>;
export type Step = z.infer<typeof StepSchema>;
export type Multiplicity = z.infer<typeof MultiplicitySchema>;

export type FlowchartElement = z.infer<typeof FlowchartElementSchema>;
export type FlowchartRelation = z.infer<typeof FlowchartRelationSchema>;
export type FlowchartDocument = z.infer<typeof FlowchartDocumentSchema>;

export type ClassElement = z.infer<typeof ClassElementSchema>;
export type ClassRelation = z.infer<typeof ClassRelationSchema>;
export type ClassDocument = z.infer<typeof ClassDocumentSchema>;

export type DiagramDocument = z.infer<typeof DiagramDocumentSchema>;
export type DiagramType = DiagramDocument['type'];
export type DiagramElement = DiagramDocument['elements'][number];
export type DiagramRelation = DiagramDocument['relations'][number];
