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

export const FLOW_DIRECTIONS = ['forward', 'backward'] as const;
export const ANIMATION_SPEEDS = ['slow', 'normal', 'fast'] as const;

/**
 * Animation of one relation, always on: dashes moving along the line (`flow`, from `from` to `to`
 * when forward) and/or a gentle `pulse`. Plain CSS, so exported SVGs animate without scripts.
 */
export const AnimateSchema = z
  .object({
    flow: z.enum(FLOW_DIRECTIONS).optional(),
    speed: z.enum(ANIMATION_SPEEDS).optional(),
    pulse: z.boolean().optional(),
  })
  .strict();

/** One frame of an optional storyboard: what to show, hide and highlight, in order. */
export const StepSchema = z
  .object({
    show: z.array(RefSchema).optional(),
    hide: z.array(RefSchema).optional(),
    highlight: z.array(RefSchema).optional(),
    /** Highlight the shortest chain of relations between two elements, flowing from → to. */
    highlightPath: z.object({ from: RefSchema, to: RefSchema }).strict().optional(),
    /** Relations whose dashes move during this step. */
    flow: z.array(RefSchema).optional(),
    /** Elements or relations that pulse during this step. */
    pulse: z.array(RefSchema).optional(),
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
    animate: AnimateSchema.optional(),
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
    animate: AnimateSchema.optional(),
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
// Builders for the other diagram types (phase 5)
//
// Every type has elements (boxes) and relations (lines). Elements may sit inside a container
// element through `parent` (a system boundary, a group, a swimlane, a package...). The builders
// keep the common fields identical across types, so tools that handle "any element" stay simple.
// ---------------------------------------------------------------------------------------------

type Kinds = readonly [string, ...string[]];

function elementSchema<K extends Kinds, E extends z.ZodRawShape>(kinds: K, extra: E) {
  return z
    .object({
      id: IdSchema,
      kind: z.enum(kinds),
      name: TextSchema,
      /** The container this element sits in (a group, system, lane, package...). */
      parent: RefSchema.optional(),
      ...extra,
      description: z.string().optional(),
    })
    .strict();
}

function relationSchema<K extends Kinds, E extends z.ZodRawShape>(kinds: K, extra: E) {
  return z
    .object({
      id: IdSchema,
      kind: z.enum(kinds),
      from: RefSchema,
      to: RefSchema,
      label: z.string().optional(),
      ...extra,
      animate: AnimateSchema.optional(),
      description: z.string().optional(),
    })
    .strict();
}

function documentSchema<
  T extends string,
  El extends z.ZodTypeAny,
  Rel extends z.ZodTypeAny,
  E extends z.ZodRawShape,
>(type: T, element: El, relation: Rel, extra: E) {
  return z
    .object({
      ...baseDocumentFields,
      type: z.literal(type),
      elements: z.array(element),
      relations: z.array(relation),
      ...extra,
    })
    .strict();
}

/** Technology or protocol shown under a name, e.g. "React", "PostgreSQL", "HTTPS/JSON". */
const technology = { technology: z.string().optional() };

// Use case -----------------------------------------------------------------------------------

export const USECASE_ELEMENT_KINDS = ['actor', 'usecase', 'system'] as const;
export const USECASE_RELATION_KINDS = [
  'association',
  'include',
  'extend',
  'generalization',
] as const;
export const UsecaseElementSchema = elementSchema(USECASE_ELEMENT_KINDS, {});
export const UsecaseRelationSchema = relationSchema(USECASE_RELATION_KINDS, {});
export const UsecaseDocumentSchema = documentSchema(
  'usecase',
  UsecaseElementSchema,
  UsecaseRelationSchema,
  {},
);

// Component ----------------------------------------------------------------------------------

export const COMPONENT_ELEMENT_KINDS = [
  'component',
  'database',
  'external',
  'queue',
  'group',
] as const;
export const COMPONENT_RELATION_KINDS = ['dependency', 'connector'] as const;
export const ComponentElementSchema = elementSchema(COMPONENT_ELEMENT_KINDS, technology);
export const ComponentRelationSchema = relationSchema(COMPONENT_RELATION_KINDS, technology);
export const ComponentDocumentSchema = documentSchema(
  'component',
  ComponentElementSchema,
  ComponentRelationSchema,
  {},
);

// Sequence -----------------------------------------------------------------------------------

export const SEQUENCE_ELEMENT_KINDS = ['actor', 'participant', 'database'] as const;
/** sync: a call (solid arrow); async: a message without waiting (open arrow); reply: dashed. */
export const SEQUENCE_RELATION_KINDS = ['sync', 'async', 'reply'] as const;
export const FRAGMENT_KINDS = ['alt', 'opt', 'loop', 'par', 'break', 'critical'] as const;

/**
 * A combined fragment: a labelled box around the messages from `from` to `to` (inclusive, in
 * document order). `else` splits it into sections, each starting at a message: the "else" of an
 * `alt`, the parallel branches of a `par`.
 */
export const FragmentSchema = z
  .object({
    id: IdSchema,
    kind: z.enum(FRAGMENT_KINDS),
    /** The guard or title of the first section, e.g. "[stock disponible]". */
    label: z.string().optional(),
    from: RefSchema,
    to: RefSchema,
    else: z.array(z.object({ at: RefSchema, label: z.string().optional() }).strict()).optional(),
    description: z.string().optional(),
  })
  .strict();

export const SequenceElementSchema = elementSchema(SEQUENCE_ELEMENT_KINDS, {});
export const SequenceRelationSchema = relationSchema(SEQUENCE_RELATION_KINDS, {});
export const SequenceDocumentSchema = documentSchema(
  'sequence',
  SequenceElementSchema,
  SequenceRelationSchema,
  {
    fragments: z.array(FragmentSchema).optional(),
  },
);

// Activity -----------------------------------------------------------------------------------

export const ACTIVITY_ELEMENT_KINDS = [
  'initial',
  'final',
  'action',
  'decision',
  'merge',
  'fork',
  'join',
  'lane',
] as const;
export const ACTIVITY_RELATION_KINDS = ['flow'] as const;
export const ActivityElementSchema = elementSchema(ACTIVITY_ELEMENT_KINDS, {});
export const ActivityRelationSchema = relationSchema(ACTIVITY_RELATION_KINDS, {});
export const ActivityDocumentSchema = documentSchema(
  'activity',
  ActivityElementSchema,
  ActivityRelationSchema,
  {},
);

// State machine ------------------------------------------------------------------------------

export const STATE_ELEMENT_KINDS = ['initial', 'final', 'state', 'composite', 'choice'] as const;
export const STATE_RELATION_KINDS = ['transition'] as const;
export const StateElementSchema = elementSchema(STATE_ELEMENT_KINDS, {});
export const StateRelationSchema = relationSchema(STATE_RELATION_KINDS, {});
export const StateDocumentSchema = documentSchema(
  'state',
  StateElementSchema,
  StateRelationSchema,
  {},
);

// Package ------------------------------------------------------------------------------------

export const PACKAGE_ELEMENT_KINDS = ['package', 'class', 'interface'] as const;
export const PACKAGE_RELATION_KINDS = ['dependency', 'import'] as const;
export const PackageElementSchema = elementSchema(PACKAGE_ELEMENT_KINDS, {
  stereotype: z.string().optional(),
});
export const PackageRelationSchema = relationSchema(PACKAGE_RELATION_KINDS, {});
export const PackageDocumentSchema = documentSchema(
  'package',
  PackageElementSchema,
  PackageRelationSchema,
  {},
);

// Deployment ---------------------------------------------------------------------------------

export const DEPLOYMENT_ELEMENT_KINDS = [
  'node',
  'device',
  'environment',
  'artifact',
  'database',
] as const;
export const DEPLOYMENT_RELATION_KINDS = ['communication', 'dependency'] as const;
export const DeploymentElementSchema = elementSchema(DEPLOYMENT_ELEMENT_KINDS, {
  stereotype: z.string().optional(),
  ...technology,
});
export const DeploymentRelationSchema = relationSchema(DEPLOYMENT_RELATION_KINDS, technology);
export const DeploymentDocumentSchema = documentSchema(
  'deployment',
  DeploymentElementSchema,
  DeploymentRelationSchema,
  {},
);

// Object -------------------------------------------------------------------------------------

export const OBJECT_ELEMENT_KINDS = ['object'] as const;
export const OBJECT_RELATION_KINDS = ['link'] as const;
export const ObjectElementSchema = elementSchema(OBJECT_ELEMENT_KINDS, {
  /** Slot values, one per line: "total = 25.50". */
  attributes: z.array(z.string()).optional(),
});
export const ObjectRelationSchema = relationSchema(OBJECT_RELATION_KINDS, {});
export const ObjectDocumentSchema = documentSchema(
  'object',
  ObjectElementSchema,
  ObjectRelationSchema,
  {},
);

// Entity-relationship ------------------------------------------------------------------------

export const ER_ELEMENT_KINDS = ['entity'] as const;
export const ER_RELATION_KINDS = ['relationship'] as const;
/** Crow's-foot ends: exactly one, zero or one, one or more, zero or more. */
export const CARDINALITIES = ['one', 'zero-or-one', 'one-or-many', 'zero-or-many'] as const;
export const CardinalitySchema = z
  .object({ from: z.enum(CARDINALITIES).optional(), to: z.enum(CARDINALITIES).optional() })
  .strict();
export const ErElementSchema = elementSchema(ER_ELEMENT_KINDS, {
  /** Columns, one per line: "id PK", "cliente_id FK", "email". */
  attributes: z.array(z.string()).optional(),
});
export const ErRelationSchema = relationSchema(ER_RELATION_KINDS, {
  cardinality: CardinalitySchema.optional(),
});
export const ErDocumentSchema = documentSchema('er', ErElementSchema, ErRelationSchema, {});

// C4 -----------------------------------------------------------------------------------------

export const C4_ELEMENT_KINDS = [
  'person',
  'system',
  'external-system',
  'container',
  'database',
  'component',
] as const;
export const C4_RELATION_KINDS = ['uses'] as const;
export const C4ElementSchema = elementSchema(C4_ELEMENT_KINDS, technology);
export const C4RelationSchema = relationSchema(C4_RELATION_KINDS, technology);
export const C4DocumentSchema = documentSchema('c4', C4ElementSchema, C4RelationSchema, {});

/** ISO calendar date, e.g. 2026-12-03. */
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DateSchema = z.string().regex(DATE_PATTERN, { message: 'must be a date like 2026-12-03' });

// Timeline -----------------------------------------------------------------------------------

export const TIMELINE_ELEMENT_KINDS = ['task', 'milestone', 'section'] as const;
export const TIMELINE_RELATION_KINDS = ['dependency'] as const;
export const TimelineElementSchema = elementSchema(TIMELINE_ELEMENT_KINDS, {
  start: DateSchema.optional(),
  end: DateSchema.optional(),
  /** Percent done, 0 to 100. */
  progress: z.number().min(0).max(100).optional(),
});
export const TimelineRelationSchema = relationSchema(TIMELINE_RELATION_KINDS, {});
export const TimelineDocumentSchema = documentSchema(
  'timeline',
  TimelineElementSchema,
  TimelineRelationSchema,
  {},
);

// Mind map -----------------------------------------------------------------------------------

export const MINDMAP_ELEMENT_KINDS = ['root', 'topic'] as const;
/** Mind map branches come from `parent`; relations are extra cross-links. */
export const MINDMAP_RELATION_KINDS = ['link'] as const;
export const MindmapElementSchema = elementSchema(MINDMAP_ELEMENT_KINDS, {});
export const MindmapRelationSchema = relationSchema(MINDMAP_RELATION_KINDS, {});
export const MindmapDocumentSchema = documentSchema(
  'mindmap',
  MindmapElementSchema,
  MindmapRelationSchema,
  {},
);

// ---------------------------------------------------------------------------------------------
// The document
// ---------------------------------------------------------------------------------------------

/** Any diagram document. `type` decides which element and relation kinds are allowed. */
export const DiagramDocumentSchema = z.discriminatedUnion('type', [
  FlowchartDocumentSchema,
  ClassDocumentSchema,
  UsecaseDocumentSchema,
  ComponentDocumentSchema,
  SequenceDocumentSchema,
  ActivityDocumentSchema,
  StateDocumentSchema,
  PackageDocumentSchema,
  DeploymentDocumentSchema,
  ObjectDocumentSchema,
  ErDocumentSchema,
  C4DocumentSchema,
  TimelineDocumentSchema,
  MindmapDocumentSchema,
]);

export type Point = z.infer<typeof PointSchema>;
export type Style = z.infer<typeof StyleSchema>;
export type Layout = z.infer<typeof LayoutSchema>;
export type Step = z.infer<typeof StepSchema>;
export type FlowDirection = (typeof FLOW_DIRECTIONS)[number];
export type AnimationSpeed = (typeof ANIMATION_SPEEDS)[number];
export type Animate = z.infer<typeof AnimateSchema>;
export type Multiplicity = z.infer<typeof MultiplicitySchema>;

export type FlowchartElement = z.infer<typeof FlowchartElementSchema>;
export type FlowchartRelation = z.infer<typeof FlowchartRelationSchema>;
export type FlowchartDocument = z.infer<typeof FlowchartDocumentSchema>;

export type ClassElement = z.infer<typeof ClassElementSchema>;
export type ClassRelation = z.infer<typeof ClassRelationSchema>;
export type ClassDocument = z.infer<typeof ClassDocumentSchema>;

export type Fragment = z.infer<typeof FragmentSchema>;
export type Cardinality = (typeof CARDINALITIES)[number];
export type TimelineDocument = z.infer<typeof TimelineDocumentSchema>;
export type MindmapDocument = z.infer<typeof MindmapDocumentSchema>;
export type SequenceDocument = z.infer<typeof SequenceDocumentSchema>;

export type DiagramDocument = z.infer<typeof DiagramDocumentSchema>;
export type DiagramType = DiagramDocument['type'];
export type DiagramElement = DiagramDocument['elements'][number];
export type DiagramRelation = DiagramDocument['relations'][number];
