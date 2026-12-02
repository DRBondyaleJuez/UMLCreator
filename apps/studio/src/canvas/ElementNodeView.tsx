import { Handle, Position, type NodeProps } from '@xyflow/react';
import { memo } from 'react';
import type { ElementNode } from './flowModel.js';

/**
 * One element on the canvas: the exporter's SVG for it, plus invisible connection handles on each
 * side. `memo` skips re-rendering a node whose data didn't change, which keeps big diagrams fast.
 */
export const ElementNodeView = memo(function ElementNodeView({ data }: NodeProps<ElementNode>) {
  const { width, height, markup, element } = data;
  return (
    <div
      className="ds-node"
      style={{ width, height }}
      data-id={element.id}
      title={element.description}
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        overflow="visible"
        dangerouslySetInnerHTML={{ __html: markup }}
      />
      {/* Connection points; dragging from one to another element creates a relation (3.3). */}
      <Handle type="target" position={Position.Top} className="ds-handle" />
      <Handle type="source" position={Position.Bottom} className="ds-handle" />
    </div>
  );
});
