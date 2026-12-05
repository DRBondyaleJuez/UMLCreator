/**
 * Turns a diagram plus its layout into React Flow nodes and edges. Pure functions, so they're
 * tested without a browser.
 *
 * React Flow ("@xyflow/react") is the canvas library: it handles pan, zoom, selection and dragging,
 * and asks us to draw each node and edge. We draw them with the same SVG code as the exporter.
 */
import type {
  DiagramDocument,
  DiagramElement,
  DiagramRelation,
  Issue,
  StepState,
} from '@diagram/core';
import type { LayoutResult, RoutedEdge } from '@diagram/layout';
import { drawingOrder, elementVisual, renderElementSvg, type Theme } from '@diagram/render';
import type { Edge, Node } from '@xyflow/react';

export interface ElementNodeData extends Record<string, unknown> {
  element: DiagramElement;
  /** The element's SVG markup, drawn at 0,0 in a box of the node's size. */
  markup: string;
  width: number;
  height: number;
  /** Where the layout put the node; a different live position means it is being dragged. */
  layoutX: number;
  layoutY: number;
  pinned: boolean;
  /** Validation issues about this element, shown as a badge. */
  issues: Issue[];
  /** True while its name is being edited on the canvas. */
  editing: boolean;
  /** Just changed on disk by someone else (an agent); highlighted for a moment. */
  externallyEdited: boolean;
  /** A container (group, system...): drawn behind the elements inside it. */
  container: boolean;
  collapsed: boolean;
  /** Elements hidden inside it while collapsed. */
  hiddenCount: number;
}

export interface RelationEdgeData extends Record<string, unknown> {
  relation: DiagramRelation;
  doc: DiagramDocument;
  /** The route from the layout; the edge redraws itself straight if a box has moved since. */
  route: RoutedEdge;
  theme: Theme;
  issues: Issue[];
  externallyEdited: boolean;
}

/** What else the canvas shows besides the diagram itself. */
export interface CanvasState {
  selection: ReadonlySet<string>;
  issues: ReadonlyMap<string, Issue[]>;
  /** Id of the element whose name is being edited, if any. */
  editing?: string | null;
  /** Ids changed on disk by someone else, to highlight. */
  externalEdits?: ReadonlySet<string>;
  /** Collapsed containers, and how many elements each hides. */
  collapsed?: ReadonlySet<string>;
  hiddenCount?: ReadonlyMap<string, number>;
  /** The storyboard step being viewed; null shows everything. */
  step?: StepState | null;
}

export type StepLook = 'hidden' | 'dim' | 'highlight' | 'normal';

/** How an item looks in a step: not there yet, dimmed behind the highlight, emphasised, or plain. */
export function stepLook(id: string, step: StepState | null | undefined): StepLook {
  if (!step) return 'normal';
  if (!step.visible.has(id)) return 'hidden';
  if (step.highlighted.size === 0) return 'normal';
  return step.highlighted.has(id) ? 'highlight' : 'dim';
}

/**
 * React Flow props for an item's step look. Hidden items stay in the DOM (so they can fade in)
 * but can't be clicked, dragged or connected; the CSS classes drive the transitions.
 */
function stepProps(id: string, step: StepState | null | undefined) {
  const look = stepLook(id, step);
  if (look === 'normal') return {};
  return {
    className: `step-${look}`,
    ...(look === 'hidden'
      ? { selectable: false, draggable: false, connectable: false, focusable: false }
      : {}),
  };
}

export type ElementNode = Node<ElementNodeData, 'element'>;
export type RelationEdge = Edge<RelationEdgeData, 'relation'>;

export function buildNodes(
  doc: DiagramDocument,
  layout: LayoutResult,
  theme: Theme,
  {
    selection,
    issues,
    editing = null,
    externalEdits = new Set(),
    collapsed = new Set(),
    hiddenCount = new Map(),
    step = null,
  }: CanvasState,
): ElementNode[] {
  // Containers first and lowest, so the elements inside them are drawn (and clicked) on top.
  return drawingOrder(doc).flatMap((element, order): ElementNode[] => {
    const container = elementVisual(doc.type, element.kind).container;
    const box = layout.nodes[element.id];
    if (!box) return []; // laid out before this element was added; the next layout includes it
    // A box pinned since this layout ran (just dropped) shows at its pin, not back where it was.
    const pin = doc.layout?.pinned?.[element.id];
    const position = pin ?? { x: box.x, y: box.y };
    return [
      {
        id: element.id,
        type: 'element',
        position,
        width: box.width,
        height: box.height,
        selected: selection.has(element.id),
        zIndex: container ? order : 1000,
        ...stepProps(element.id, step),
        data: {
          element,
          markup: renderElementSvg(
            doc.type,
            element,
            { x: 0, y: 0, width: box.width, height: box.height },
            theme,
          ),
          width: box.width,
          height: box.height,
          layoutX: box.x,
          layoutY: box.y,
          pinned: pin !== undefined,
          issues: issues.get(element.id) ?? [],
          editing: editing === element.id,
          externallyEdited: externalEdits.has(element.id),
          container,
          collapsed: collapsed.has(element.id),
          hiddenCount: hiddenCount.get(element.id) ?? 0,
        },
      },
    ];
  });
}

export function buildEdges(
  doc: DiagramDocument,
  layout: LayoutResult,
  theme: Theme,
  { selection, issues, externalEdits = new Set(), step = null }: CanvasState,
): RelationEdge[] {
  return doc.relations.flatMap((relation): RelationEdge[] => {
    const route = layout.edges[relation.id];
    if (!route || !layout.nodes[relation.from] || !layout.nodes[relation.to]) return [];
    return [
      {
        id: relation.id,
        type: 'relation',
        source: relation.from,
        target: relation.to,
        selected: selection.has(relation.id),
        ...stepProps(relation.id, step),
        data: {
          relation,
          doc,
          route,
          theme,
          issues: issues.get(relation.id) ?? [],
          externallyEdited: externalEdits.has(relation.id),
        },
      },
    ];
  });
}

/** True when two id lists hold the same ids, ignoring order. */
export function sameIds(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}
