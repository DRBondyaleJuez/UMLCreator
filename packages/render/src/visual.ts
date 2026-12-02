/**
 * The visual language: how each element kind and relation kind is drawn. The SVG renderer, the
 * legend and (in phase 3) the studio canvas all read this one table, so a decision diamond looks
 * the same everywhere.
 */
import type {
  ClassElement,
  ClassRelation,
  DiagramType,
  FlowchartElement,
  FlowchartRelation,
} from '@diagram/core';

export type Shape = 'pill' | 'rect' | 'diamond' | 'parallelogram' | 'class-box';

/** Line-end symbols. Each points along the line, with its tip on the element's border. */
export type Marker =
  | 'none'
  | 'arrow'
  | 'open-arrow'
  | 'hollow-triangle'
  | 'filled-diamond'
  | 'hollow-diamond';

export const MARKERS: readonly Exclude<Marker, 'none'>[] = [
  'arrow',
  'open-arrow',
  'hollow-triangle',
  'filled-diamond',
  'hollow-diamond',
];

export interface ElementVisual {
  shape: Shape;
  /** Index into `theme.categorical`. */
  color: number;
  dashedBorder: boolean;
  /** Shown as «...» above the name when the element has no stereotype of its own. */
  impliedStereotype?: string;
  /** UML writes abstract class names in italics. */
  italicName: boolean;
  /** Name in the legend. */
  label: string;
}

export interface RelationVisual {
  dashed: boolean;
  /** Symbol at the `from` end. */
  startMarker: Marker;
  /** Symbol at the `to` end. */
  endMarker: Marker;
  label: string;
}

const element = (
  shape: Shape,
  color: number,
  label: string,
  extra: Partial<ElementVisual> = {},
): ElementVisual => ({ shape, color, label, dashedBorder: false, italicName: false, ...extra });

const relation = (
  label: string,
  endMarker: Marker,
  extra: Partial<RelationVisual> = {},
): RelationVisual => ({ label, endMarker, startMarker: 'none', dashed: false, ...extra });

export const ELEMENT_VISUALS: {
  flowchart: Record<FlowchartElement['kind'], ElementVisual>;
  class: Record<ClassElement['kind'], ElementVisual>;
} = {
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
};

export const RELATION_VISUALS: {
  flowchart: Record<FlowchartRelation['kind'], RelationVisual>;
  class: Record<ClassRelation['kind'], RelationVisual>;
} = {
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
};

/** How an element of `kind` is drawn in a diagram of `type`. */
export function elementVisual(type: DiagramType, kind: string): ElementVisual {
  const visual = (ELEMENT_VISUALS[type] as Record<string, ElementVisual>)[kind];
  if (!visual) throw new Error(`No visual for element kind '${kind}' in a ${type} diagram.`);
  return visual;
}

/** How a relation of `kind` is drawn in a diagram of `type`. */
export function relationVisual(type: DiagramType, kind: string): RelationVisual {
  const visual = (RELATION_VISUALS[type] as Record<string, RelationVisual>)[kind];
  if (!visual) throw new Error(`No visual for relation kind '${kind}' in a ${type} diagram.`);
  return visual;
}
