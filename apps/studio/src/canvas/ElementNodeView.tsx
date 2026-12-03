import { Handle, Position, type NodeProps } from '@xyflow/react';
import { memo, useEffect, useRef } from 'react';
import { useCanvasActions } from './canvasActions.js';
import type { ElementNode } from './flowModel.js';

const SIDES = [Position.Top, Position.Right, Position.Bottom, Position.Left];

/** Text box over the element while its name is edited (double-click). */
function NameEditor({ id, name }: { id: string; name: string }) {
  const { finishRename } = useCanvasActions();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  return (
    <input
      ref={input}
      className="ds-name-editor nodrag"
      defaultValue={name}
      aria-label="Name"
      onKeyDown={(event) => {
        if (event.key === 'Enter') finishRename(id, event.currentTarget.value);
        if (event.key === 'Escape') finishRename(id, null);
        event.stopPropagation();
      }}
      onBlur={(event) => finishRename(id, event.currentTarget.value)}
    />
  );
}

/**
 * One element on the canvas: the exporter's SVG for it, a badge when it has problems, and
 * connection handles on each side (drag from one element to another to relate them).
 * `memo` skips re-rendering a node whose data didn't change, which keeps big diagrams fast.
 */
export const ElementNodeView = memo(function ElementNodeView({ data }: NodeProps<ElementNode>) {
  const { width, height, markup, element, issues, editing, externallyEdited } = data;
  const { toggleCollapse } = useCanvasActions();
  const errors = issues.filter((i) => i.severity === 'error').length;
  return (
    <div
      className={`ds-node${externallyEdited ? ' agent-edited' : ''}`}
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
      {issues.length > 0 && (
        <span
          className={`ds-badge ${errors > 0 ? 'error' : 'warning'}`}
          title={issues.map((i) => `${i.severity}: ${i.message}`).join('\n')}
        >
          {issues.length}
        </span>
      )}
      {externallyEdited && <span className="ds-agent-badge">edited by agent</span>}
      {/* C4 boundaries are zoomed into, not collapsed. */}
      {data.container && (element.kind as string) !== 'boundary' && (
        <button
          className="ds-collapse nodrag"
          title={data.collapsed ? `Expand (${data.hiddenCount} hidden)` : 'Collapse'}
          aria-label={data.collapsed ? `Expand ${element.name}` : `Collapse ${element.name}`}
          onClick={(event) => {
            event.stopPropagation();
            toggleCollapse(element.id);
          }}
        >
          {data.collapsed ? `+${data.hiddenCount}` : '−'}
        </button>
      )}
      {editing && <NameEditor id={element.id} name={element.name} />}
      {SIDES.map((side) => (
        <Handle key={side} id={side} type="source" position={side} className="ds-handle" />
      ))}
    </div>
  );
});
