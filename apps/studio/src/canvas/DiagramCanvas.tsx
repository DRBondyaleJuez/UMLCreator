import { getTheme, markerDefs } from '@diagram/render';
import {
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  BackgroundVariant,
  ControlButton,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type OnEdgesChange,
  type OnNodesChange,
  type OnSelectionChangeParams,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { studioStore, useStudio } from '../store.js';
import { useColorScheme } from '../useColorScheme.js';
import { ElementNodeView } from './ElementNodeView.js';
import {
  buildEdges,
  buildNodes,
  sameIds,
  type ElementNode,
  type RelationEdge,
} from './flowModel.js';
import { RelationEdgeView } from './RelationEdgeView.js';
import { useLayout } from './useLayout.js';

const nodeTypes = { element: ElementNodeView };
const edgeTypes = { relation: RelationEdgeView };

/** True when a key press is meant for a text field, not for the canvas. */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
    target.closest('.cm-editor') !== null
  );
}

function Canvas() {
  const doc = useStudio((s) => s.doc);
  const path = useStudio((s) => s.path);
  const selection = useStudio((s) => s.selection);
  const scheme = useColorScheme();
  const theme = useMemo(() => getTheme(scheme), [scheme]);
  const { layout, fresh } = useLayout(doc, theme);
  const flow = useReactFlow();

  // React Flow keeps working copies of the nodes and edges (it records sizes, selection and
  // drag positions in them). They are rebuilt from the document whenever it or its layout changes.
  const selected = useMemo(() => new Set(selection), [selection]);
  const [nodes, setNodes] = useState<ElementNode[]>([]);
  const [edges, setEdges] = useState<RelationEdge[]>([]);
  useEffect(() => {
    setNodes(doc && layout ? buildNodes(doc, layout, theme, selected) : []);
    setEdges(doc && layout ? buildEdges(doc, layout, theme, selected) : []);
  }, [doc, layout, theme, selected]);
  const onNodesChange: OnNodesChange<ElementNode> = useCallback(
    (changes) => setNodes((current) => applyNodeChanges(changes, current)),
    [],
  );
  const onEdgesChange: OnEdgesChange<RelationEdge> = useCallback(
    (changes) => setEdges((current) => applyEdgeChanges(changes, current)),
    [],
  );

  // Fitting uses the layout's rectangles, not React Flow's measurements: with only visible
  // elements rendered, off-screen nodes are never measured.
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const fit = useCallback(
    (ids?: ReadonlySet<string>, duration = 0) => {
      const current = layoutRef.current;
      if (!current) return;
      const rects = Object.values(current.nodes).filter((n) => !ids || ids.has(n.id));
      if (rects.length === 0) return;
      const x = Math.min(...rects.map((r) => r.x));
      const y = Math.min(...rects.map((r) => r.y));
      const width = Math.max(...rects.map((r) => r.x + r.width)) - x;
      const height = Math.max(...rects.map((r) => r.y + r.height)) - y;
      void flow.fitBounds({ x, y, width, height }, { padding: ids ? 0.3 : 0.08, duration });
    },
    [flow],
  );

  // Fit the whole diagram when a different file opens and its first layout arrives.
  const fittedPath = useRef<string | null>(null);
  useEffect(() => {
    if (layout && fresh && path !== fittedPath.current) {
      fittedPath.current = path;
      requestAnimationFrame(() => fit());
    }
  }, [layout, fresh, path, fit]);

  const onSelectionChange = useCallback(({ nodes, edges }: OnSelectionChangeParams) => {
    const ids = [...nodes.map((n) => n.id), ...edges.map((e) => e.id)];
    if (!sameIds(ids, studioStore.getState().selection)) studioStore.getState().select(ids);
  }, []);

  // Keyboard: + and - zoom, 0 fits everything, 1 is 100%, F fits the selection.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
      const options = { duration: 200 };
      switch (event.key) {
        case '+':
        case '=':
          void flow.zoomIn(options);
          break;
        case '-':
          void flow.zoomOut(options);
          break;
        case '0':
          fit(undefined, options.duration);
          break;
        case '1':
          void flow.zoomTo(1, options);
          break;
        case 'f':
        case 'F': {
          const ids = new Set(studioStore.getState().selection);
          if (ids.size > 0) fit(ids, options.duration);
          break;
        }
        default:
          return;
      }
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flow, fit]);

  return (
    <>
      {/* Arrowhead definitions, shared by every line on the canvas. */}
      <svg className="ds-marker-defs" aria-hidden="true">
        <defs dangerouslySetInnerHTML={{ __html: markerDefs(theme) }} />
      </svg>
      <ReactFlow<ElementNode, RelationEdge>
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onSelectionChange={onSelectionChange}
        nodesDraggable={false}
        nodesConnectable={false}
        deleteKeyCode={null}
        minZoom={0.1}
        maxZoom={4}
        onlyRenderVisibleElements
        colorMode={scheme}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} />
        <MiniMap pannable zoomable nodeStrokeWidth={2} style={{ width: 160, height: 100 }} />
        <Controls showInteractive={false} showFitView={false}>
          <ControlButton
            onClick={() => fit(undefined, 200)}
            title="Fit to screen (0)"
            aria-label="Fit to screen"
          >
            ⤢
          </ControlButton>
        </Controls>
      </ReactFlow>
    </>
  );
}

/** The interactive canvas. */
export function DiagramCanvas() {
  return (
    <ReactFlowProvider>
      <Canvas />
    </ReactFlowProvider>
  );
}
