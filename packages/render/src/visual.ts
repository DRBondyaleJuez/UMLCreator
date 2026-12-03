/**
 * The visual language: how each element kind and relation kind is drawn. The SVG renderer, the
 * legend and the studio canvas all read this one table, so a decision diamond looks the same
 * everywhere. Adding a diagram type means adding its rows here.
 */
import type { DiagramType } from '@diagram/core';

export type Shape =
  | 'pill'
  | 'rect'
  | 'diamond'
  | 'parallelogram'
  | 'class-box'
  | 'ellipse'
  | 'actor'
  | 'cylinder'
  | 'queue'
  | 'component'
  | 'frame'
  | 'rounded'
  | 'dot'
  | 'bullseye'
  | 'bar'
  | 'choice'
  | 'lane'
  | 'folder'
  | 'node3d'
  | 'document'
  | 'person'
  | 'gantt'
  | 'band';

/** Line-end symbols. Each points along the line, with its tip on the element's border. */
export type Marker =
  | 'none'
  | 'arrow'
  | 'open-arrow'
  | 'hollow-triangle'
  | 'filled-diamond'
  | 'hollow-diamond'
  | 'er-one'
  | 'er-zero-one'
  | 'er-one-many'
  | 'er-zero-many';

export const MARKERS: readonly Exclude<Marker, 'none'>[] = [
  'arrow',
  'open-arrow',
  'hollow-triangle',
  'filled-diamond',
  'hollow-diamond',
  'er-one',
  'er-zero-one',
  'er-one-many',
  'er-zero-many',
];

/** Crow's-foot line end for each ER cardinality. */
export const CARDINALITY_MARKERS: Record<string, Marker> = {
  one: 'er-one',
  'zero-or-one': 'er-zero-one',
  'one-or-many': 'er-one-many',
  'zero-or-many': 'er-zero-many',
};

export interface ElementVisual {
  shape: Shape;
  /** Index into `theme.categorical`. */
  color: number;
  dashedBorder: boolean;
  /** Shown as «...» above the name when the element has no stereotype of its own. */
  impliedStereotype?: string;
  /** UML writes abstract class names in italics. */
  italicName: boolean;
  /** A container (group, system boundary...): drawn behind the elements inside it. */
  container: boolean;
  /** UML underlines the names of objects (instances), e.g. "pedido1 : Pedido". */
  underlineName: boolean;
  /** Boxes with one list of lines (object slots, table columns) instead of attributes + methods. */
  singleCompartment: boolean;
  /** C4 shows what a box is under its name: "[Container: React]". */
  typeLabel?: string;
  /** Show the element's description inside the box (C4). */
  showDescription: boolean;
  /** Name in the legend. */
  label: string;
}

export interface RelationVisual {
  dashed: boolean;
  /** Symbol at the `from` end. */
  startMarker: Marker;
  /** Symbol at the `to` end. */
  endMarker: Marker;
  /** Shown on the line when the relation has no label of its own, e.g. «include». */
  impliedLabel?: string;
  label: string;
}

const element = (
  shape: Shape,
  color: number,
  label: string,
  extra: Partial<ElementVisual> = {},
): ElementVisual => ({
  shape,
  color,
  label,
  dashedBorder: false,
  italicName: false,
  container: ['frame', 'lane', 'folder', 'node3d', 'band'].includes(shape),
  underlineName: false,
  singleCompartment: false,
  showDescription: false,
  ...extra,
});

const relation = (
  label: string,
  endMarker: Marker,
  extra: Partial<RelationVisual> = {},
): RelationVisual => ({ label, endMarker, startMarker: 'none', dashed: false, ...extra });

// Colour indices: 0 blue, 1 green, 2 amber, 3 violet, 4 rose, 5 teal, 6 orange, 7 slate.

export const ELEMENT_VISUALS: Record<DiagramType, Record<string, ElementVisual>> = {
  flowchart: {
    start: element('pill', 1, 'Start'),
    end: element('pill', 4, 'End'),
    process: element('rect', 0, 'Process'),
    decision: element('diamond', 2, 'Decision'),
    io: element('parallelogram', 3, 'Input / output'),
  },
  class: {
    class: element('class-box', 0, 'Class'),
    abstract: element('class-box', 5, 'Abstract class', { italicName: true }),
    interface: element('class-box', 3, 'Interface', { impliedStereotype: 'interface' }),
    enum: element('class-box', 6, 'Enumeration', { impliedStereotype: 'enumeration' }),
  },
  usecase: {
    actor: element('actor', 3, 'Actor'),
    usecase: element('ellipse', 0, 'Use case'),
    system: element('frame', 7, 'System'),
  },
  component: {
    component: element('component', 0, 'Component'),
    database: element('cylinder', 5, 'Database'),
    external: element('rect', 2, 'External system', {
      dashedBorder: true,
      impliedStereotype: 'external',
    }),
    queue: element('queue', 6, 'Queue'),
    group: element('frame', 7, 'Group'),
  },
  sequence: {
    actor: element('actor', 3, 'Actor'),
    participant: element('rect', 0, 'Participant'),
    database: element('cylinder', 5, 'Database'),
  },
  activity: {
    initial: element('dot', 7, 'Start'),
    final: element('bullseye', 7, 'End'),
    action: element('rounded', 0, 'Action'),
    decision: element('choice', 2, 'Decision'),
    merge: element('choice', 2, 'Merge'),
    fork: element('bar', 7, 'Fork'),
    join: element('bar', 7, 'Join'),
    lane: element('lane', 7, 'Swimlane'),
  },
  state: {
    initial: element('dot', 7, 'Initial state'),
    final: element('bullseye', 7, 'Final state'),
    state: element('rounded', 0, 'State'),
    composite: element('frame', 5, 'Composite state'),
    choice: element('choice', 2, 'Choice'),
  },
  package: {
    package: element('folder', 7, 'Package'),
    class: element('class-box', 0, 'Class'),
    interface: element('class-box', 3, 'Interface', { impliedStereotype: 'interface' }),
  },
  deployment: {
    node: element('node3d', 7, 'Node'),
    device: element('node3d', 3, 'Device', { impliedStereotype: 'device' }),
    environment: element('frame', 5, 'Execution environment', {
      dashedBorder: true,
      impliedStereotype: 'executionEnvironment',
    }),
    artifact: element('document', 0, 'Artifact', { impliedStereotype: 'artifact' }),
    database: element('cylinder', 5, 'Database'),
  },
  object: {
    object: element('class-box', 0, 'Object', { underlineName: true, singleCompartment: true }),
  },
  er: {
    entity: element('class-box', 0, 'Entity (table)', { singleCompartment: true }),
  },
  c4: {
    person: element('person', 3, 'Person', { typeLabel: 'Person', showDescription: true }),
    system: element('rounded', 0, 'Software system', {
      typeLabel: 'Software System',
      showDescription: true,
    }),
    'external-system': element('rounded', 7, 'External system', {
      typeLabel: 'External System',
      showDescription: true,
    }),
    container: element('rounded', 5, 'Container', {
      typeLabel: 'Container',
      showDescription: true,
    }),
    database: element('cylinder', 5, 'Database', { typeLabel: 'Container', showDescription: true }),
    component: element('rounded', 1, 'Component', {
      typeLabel: 'Component',
      showDescription: true,
    }),
    // Only in views: the box you zoomed into, drawn around its contents.
    boundary: element('frame', 7, 'Boundary', { dashedBorder: true }),
  },
  timeline: {
    task: element('gantt', 0, 'Task'),
    milestone: element('choice', 4, 'Milestone'),
    section: element('band', 7, 'Section'),
  },
  mindmap: {
    root: element('ellipse', 0, 'Central idea'),
    // Topics are containers in the data (they hold subtopics) but are drawn as pills.
    topic: element('pill', 5, 'Topic', { container: false }),
  },
};

export const RELATION_VISUALS: Record<DiagramType, Record<string, RelationVisual>> = {
  flowchart: {
    flow: relation('Flow', 'arrow'),
  },
  class: {
    association: relation('Association', 'open-arrow'),
    aggregation: relation('Aggregation', 'none', { startMarker: 'hollow-diamond' }),
    composition: relation('Composition', 'none', { startMarker: 'filled-diamond' }),
    inheritance: relation('Inheritance', 'hollow-triangle'),
    realization: relation('Realization', 'hollow-triangle', { dashed: true }),
    dependency: relation('Dependency', 'open-arrow', { dashed: true }),
  },
  usecase: {
    association: relation('Association', 'none'),
    include: relation('Include', 'open-arrow', { dashed: true, impliedLabel: '«include»' }),
    extend: relation('Extend', 'open-arrow', { dashed: true, impliedLabel: '«extend»' }),
    generalization: relation('Generalization', 'hollow-triangle'),
  },
  component: {
    dependency: relation('Dependency', 'open-arrow', { dashed: true }),
    connector: relation('Connector', 'arrow'),
  },
  sequence: {
    sync: relation('Call', 'arrow'),
    async: relation('Asynchronous message', 'open-arrow'),
    reply: relation('Reply', 'open-arrow', { dashed: true }),
  },
  activity: {
    flow: relation('Flow', 'arrow'),
  },
  state: {
    transition: relation('Transition', 'arrow'),
  },
  package: {
    dependency: relation('Dependency', 'open-arrow', { dashed: true }),
    import: relation('Import', 'open-arrow', { dashed: true, impliedLabel: '«import»' }),
  },
  deployment: {
    communication: relation('Communication', 'none'),
    dependency: relation('Dependency', 'open-arrow', { dashed: true }),
  },
  object: {
    link: relation('Link', 'none'),
  },
  er: {
    relationship: relation('Relationship', 'none'),
  },
  c4: {
    uses: relation('Uses', 'open-arrow', { dashed: true }),
  },
  timeline: {
    dependency: relation('Dependency', 'arrow'),
  },
  mindmap: {
    link: relation('Cross-link', 'open-arrow', { dashed: true }),
  },
};

/** The line ends of one relation: its kind's, or for ER its cardinality's crow's feet. */
export function relationEnds(
  type: DiagramType,
  relation: { kind: string; cardinality?: { from?: string; to?: string } },
): { start: Marker; end: Marker } {
  const visual = relationVisual(type, relation.kind);
  const card = relation.cardinality;
  return {
    start: (card?.from && CARDINALITY_MARKERS[card.from]) || visual.startMarker,
    end: (card?.to && CARDINALITY_MARKERS[card.to]) || visual.endMarker,
  };
}

/** How an element of `kind` is drawn in a diagram of `type`. */
export function elementVisual(type: DiagramType, kind: string): ElementVisual {
  const visual = ELEMENT_VISUALS[type]?.[kind];
  if (!visual) throw new Error(`No visual for element kind '${kind}' in a ${type} diagram.`);
  return visual;
}

/** How a relation of `kind` is drawn in a diagram of `type`. */
export function relationVisual(type: DiagramType, kind: string): RelationVisual {
  const visual = RELATION_VISUALS[type]?.[kind];
  if (!visual) throw new Error(`No visual for relation kind '${kind}' in a ${type} diagram.`);
  return visual;
}
