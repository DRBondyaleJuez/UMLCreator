import { straightEdge, type Rect } from '@diagram/layout';
import { renderRelationSvg } from '@diagram/render';
import { useInternalNode, type EdgeProps, type InternalNode } from '@xyflow/react';
import { memo } from 'react';
import { useCanvasActions } from './canvasActions.js';
import type { ElementNode, RelationEdge } from './flowModel.js';

/** Where the node is now (it may be mid-drag) and whether that differs from the layout. */
function current(node: InternalNode | undefined): { rect: Rect; moved: boolean } | null {
  if (!node) return null;
  const { x, y } = node.internals.positionAbsolute;
  const data = node.data as ElementNode['data'];
  const rect = { x, y, width: data.width, height: data.height };
  const moved = Math.abs(x - data.layoutX) > 0.5 || Math.abs(y - data.layoutY) > 0.5;
  return { rect, moved };
}

/**
 * One relation on the canvas, drawn by the exporter's code along the layout's route. While a box
 * is being dragged, the line follows it as a straight line, like pinned boxes in exports.
 */
export const RelationEdgeView = memo(function RelationEdgeView({
  source,
  target,
  data,
}: EdgeProps<RelationEdge>) {
  const from = current(useInternalNode(source));
  const to = current(useInternalNode(target));
  const { startReorder } = useCanvasActions();
  if (!data || !from || !to) return null;

  const { relation, doc, route, theme, issues, externallyEdited } = data;
  const reorderable = doc.type === 'sequence';
  const edge = from.moved || to.moved ? straightEdge(route, from.rect, to.rect) : route;
  const drawn = renderRelationSvg(
    doc,
    relation,
    edge,
    { [source]: from.rect, [target]: to.rect },
    theme,
  );
  if (!drawn) return null;
  const d = drawn.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');

  return (
    <g
      className={`ds-edge${issues.some((i) => i.severity === 'error') ? ' has-error' : issues.length ? ' has-warning' : ''}${externallyEdited ? ' agent-edited' : ''}`}
      data-id={relation.id}
    >
      {issues.length > 0 && <title>{issues.map((i) => i.message).join('\n')}</title>}
      {/* A wide invisible path makes the thin line easy to click. */}
      <path
        d={d}
        fill="none"
        stroke="transparent"
        strokeWidth={16}
        // In sequence diagrams the line can be dragged up or down; `nopan` stops the canvas panning.
        className={`react-flow__edge-interaction${reorderable ? ' nopan ds-reorderable' : ''}`}
        onPointerDown={reorderable ? (event) => startReorder(relation.id, event) : undefined}
      />
      <g dangerouslySetInnerHTML={{ __html: drawn.line + drawn.labels.join('') }} />
    </g>
  );
});
