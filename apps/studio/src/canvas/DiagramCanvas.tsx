import {
  c4View,
  c4Zoomable,
  addPath,
  DIAGRAM_TYPES,
  shortestPath,
  stepStates,
  type StepState,
  type DiagramDocument,
  type DiagramElement,
} from '@diagram/core';
import {
  elementGeometry,
  elementVisual,
  getTheme,
  markerDefs,
  relationVisual,
  renderLayoutExtras,
} from '@diagram/render';
import {
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  BackgroundVariant,
  ConnectionMode,
  ControlButton,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  ViewportPortal,
  type Connection,
  type NodePositionChange,
  type OnEdgesChange,
  type OnNodesChange,
  type OnSelectionChangeParams,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Palette, PALETTE_MIME } from '../components/Palette.js';
import { dropOps, snapToGuides, type Guide } from '../editing/arrange.js';
import { collapseView } from '../editing/collapse.js';
import {
  allowedRelationKinds,
  issuesByItem,
  newElementOps,
  newRelationOps,
} from '../editing/create.js';
import {
  moveStep,
  NEXT_KEYS,
  PresentationOverlay,
  PREVIOUS_KEYS,
  useFullscreen,
} from '../components/Presentation.js';
import { PeerLayer } from '../collab/PeerLayer.js';
import { setLocalPointer } from '../collab/session.js';
import { StepPlayer } from '../components/StepPlayer.js';
import { TraceBar } from '../components/TraceBar.js';
import { currentStep, studioStore, useStudio } from '../store.js';
import { useColorScheme } from '../useColorScheme.js';
import { prefersReducedMotion, presentFocus, stepFocus, viewportToFit } from './camera.js';
import { CanvasActionsContext } from './canvasActions.js';
import { ElementMenu } from './ElementMenu.js';
import { ElementNodeView } from './ElementNodeView.js';
import { editShortcut } from './shortcuts.js';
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

/** Where you are in a C4 model: "Context › Tienda online › API"; click a step to go there. */
function C4Breadcrumb({
  doc,
  focus,
  onFocus,
}: {
  doc: DiagramDocument;
  focus: string | undefined;
  onFocus: (id: string | undefined) => void;
}) {
  const elements: DiagramElement[] = doc.elements;
  const path: DiagramElement[] = [];
  let current = focus;
  while (current) {
    const element = elements.find((e) => e.id === current);
    if (!element || path.includes(element)) break;
    path.unshift(element);
    current = 'parent' in element ? element.parent : undefined;
  }
  return (
    <nav className="c4-breadcrumb" aria-label="C4 zoom level">
      <button onClick={() => onFocus(undefined)} aria-current={!focus}>
        Context
      </button>
      {path.map((element) => (
        <span key={element.id}>
          {' › '}
          <button onClick={() => onFocus(element.id)} aria-current={element.id === focus}>
            {element.name}
          </button>
        </span>
      ))}
      <span className="hint"> · double-click a system or container to zoom in</span>
    </nav>
  );
}

/** Ids of the nodes inside a container, at any depth. */
function descendantIds(nodes: readonly ElementNode[], id: string): string[] {
  const children = nodes.filter((n) => 'parent' in n.data.element && n.data.element.parent === id);
  return children.flatMap((child) => [child.id, ...descendantIds(nodes, child.id)]);
}

function Canvas() {
  const doc = useStudio((s) => s.doc);
  const path = useStudio((s) => s.path);
  const selection = useStudio((s) => s.selection);
  const scheme = useColorScheme();
  const theme = useMemo(() => getTheme(scheme), [scheme]);
  // Collapsed groups: a way of looking at the diagram, kept per file, never saved.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => setCollapsed(new Set()), [path]);
  // C4 models are shown one zoom level at a time; double-click a system or container to go in.
  const [focus, setFocus] = useState<string | undefined>(undefined);
  useEffect(() => setFocus(undefined), [path]);
  const view = useMemo(() => {
    if (!doc) return null;
    if (doc.type === 'c4')
      return { doc: c4View(doc, focus), hiddenCount: new Map<string, number>() };
    return collapseView(doc, collapsed);
  }, [doc, collapsed, focus]);
  const zoomable = useMemo(() => new Set(doc?.type === 'c4' ? c4Zoomable(doc) : []), [doc]);
  const viewDoc = view?.doc ?? null;
  const { layout, fresh } = useLayout(viewDoc, theme);
  const flow = useReactFlow();

  // React Flow keeps working copies of the nodes and edges (it records sizes, selection and
  // drag positions in them). They are rebuilt from the document whenever it or its layout changes.
  const issues = useStudio((s) => s.issues);
  const [editing, setEditing] = useState<string | null>(null);
  const externalEdits = useStudio((s) => s.externalEdits);
  // The storyboard step being viewed decides what is visible, dimmed or highlighted.
  const stepIndex = useStudio(currentStep);
  const presenting = useStudio((s) => s.presenting);
  const [laser, setLaser] = useState(false);
  useEffect(() => {
    if (!presenting) setLaser(false);
  }, [presenting]);
  useFullscreen(presenting);
  const states = useMemo(() => (doc ? stepStates(doc) : []), [doc]);
  const step = stepIndex === null ? null : (states[stepIndex] ?? null);
  // "Trace path" lights up the chain between two elements, on top of the step being viewed.
  const trace = useStudio((s) => s.trace);
  const traced = useMemo(
    () => (doc && trace ? shortestPath(doc, trace.from, trace.to) : null),
    [doc, trace],
  );
  const shown = useMemo((): StepState | null => {
    if (!doc || !traced) return step;
    const all = [...doc.elements.map((e) => e.id), ...doc.relations.map((r) => r.id)];
    const state: StepState = {
      visible: new Set(step?.visible ?? all),
      highlighted: new Set(),
      entering: new Set(),
      flowing: new Map(),
      pulsing: step?.pulsing ?? new Set(),
    };
    addPath(doc, traced, state);
    return state;
  }, [doc, step, traced]);
  const canvasState = useMemo(
    () => ({
      selection: new Set(selection),
      issues: doc ? issuesByItem(doc, issues) : new Map(),
      editing,
      externalEdits: new Set(externalEdits),
      collapsed,
      hiddenCount: view?.hiddenCount ?? new Map(),
      step: shown,
    }),
    [doc, selection, issues, editing, externalEdits, collapsed, view, shown],
  );
  const [nodes, setNodes] = useState<ElementNode[]>([]);
  const [edges, setEdges] = useState<RelationEdge[]>([]);
  useEffect(() => {
    setNodes(viewDoc && layout ? buildNodes(viewDoc, layout, theme, canvasState) : []);
    setEdges(viewDoc && layout ? buildEdges(viewDoc, layout, theme, canvasState) : []);
  }, [viewDoc, layout, theme, canvasState]);
  // While one box is dragged, snap it to the edges and centres of the others and show guides.
  const [guides, setGuides] = useState<Guide[]>([]);
  const onNodesChange: OnNodesChange<ElementNode> = useCallback((all) => {
    // Some synthetic pointer events (automation tools) yield NaN positions; ignore those moves.
    const changes = all.filter(
      (c) =>
        c.type !== 'position' ||
        !c.position ||
        (Number.isFinite(c.position.x) && Number.isFinite(c.position.y)),
    );
    setNodes((current) => {
      const moves = changes.filter((c) => c.type === 'position' && c.dragging && c.position);
      if (moves.length === 1) {
        const move = moves[0] as NodePositionChange;
        const node = current.find((n) => n.id === move.id);
        if (node && move.position) {
          const others = current
            .filter((n) => n.id !== move.id && !n.selected)
            .map((n) => ({ ...n.position, width: n.data.width, height: n.data.height }));
          const snapped = snapToGuides(
            { ...move.position, width: node.data.width, height: node.data.height },
            others,
          );
          move.position = { x: snapped.x, y: snapped.y };
          setGuides(snapped.guides);
        }
      }
      // A dragged container carries the elements inside it along.
      const shifts = new Map<string, { dx: number; dy: number }>();
      for (const change of changes) {
        if (change.type !== 'position' || !change.position) continue;
        const node = current.find((n) => n.id === change.id);
        if (!node?.data.container) continue;
        const delta = {
          dx: change.position.x - node.position.x,
          dy: change.position.y - node.position.y,
        };
        for (const id of descendantIds(current, change.id)) shifts.set(id, delta);
      }
      const next = applyNodeChanges(changes, current);
      return shifts.size === 0
        ? next
        : next.map((n) => {
            const shift = shifts.get(n.id);
            return shift
              ? { ...n, position: { x: n.position.x + shift.dx, y: n.position.y + shift.dy } }
              : n;
          });
    });
  }, []);

  /** Current rectangles of the elements (including any drag in progress). */
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const currentRects = useCallback(
    () =>
      Object.fromEntries(
        nodesRef.current.map((n) => [
          n.id,
          { ...n.position, width: n.data.width, height: n.data.height },
        ]),
      ),
    [],
  );

  // Dropping a dragged box pins it where it is: one undo step for the whole drag.
  const onNodeDragStop = useCallback(
    (_event: unknown, _node: ElementNode, dragged: ElementNode[]) => {
      setGuides([]);
      studioStore
        .getState()
        .apply(dropOps(dragged.map((n) => ({ id: n.id, x: n.position.x, y: n.position.y }))));
    },
    [],
  );

  // Sequence diagrams: a message being dragged to a new row, and where it would go.
  const [reorder, setReorder] = useState<{ id: string; y: number } | null>(null);
  const family = viewDoc ? DIAGRAM_TYPES[viewDoc.type].layout : 'graph';
  // Lifelines, activation bars, fragments and footers, drawn by the same code as exports.
  const extras = useMemo(() => {
    if (!viewDoc || !layout || (!layout.sequence && !layout.timeline && !layout.mindmap)) return '';
    const { back, front } = renderLayoutExtras(viewDoc, layout, theme);
    return back + front;
  }, [viewDoc, layout, theme]);

  // Right-click menu on an element.
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const onEdgesChange: OnEdgesChange<RelationEdge> = useCallback(
    (changes) => setEdges((current) => applyEdgeChanges(changes, current)),
    [],
  );

  // Fitting uses the layout's rectangles, not React Flow's measurements: with only visible
  // elements rendered, off-screen nodes are never measured.
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const wrapper = useRef<HTMLDivElement>(null);
  const pointerFrame = useRef<number | null>(null);
  const fit = useCallback(
    (ids?: ReadonlySet<string>, duration = 0) => {
      const current = layoutRef.current;
      if (!current) return;
      // The whole drawing: its bounds include lifelines, footers and labels, not just boxes.
      if (!ids) {
        void flow.fitBounds(current.bounds, { padding: 0.08, duration });
        return;
      }
      const rects = Object.values(current.nodes).filter((n) => ids.has(n.id));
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

  // Moving to another step frames what it shows (its highlight, else everything visible); leaving
  // the steps frames the whole diagram again. Only step changes move the camera, not edits.
  // Presenting frames what each step brings in and highlights, a little slower (600 ms, the
  // viewport's ease-in-out), so the move reads as one calm motion.
  const stepRef = useRef(step);
  stepRef.current = step;
  const shownStep = useRef<string | null>(null);
  useEffect(() => {
    const key = `${presenting}:${stepIndex}`;
    const previous = shownStep.current;
    shownStep.current = key;
    if (key === previous) return;
    const move = () => {
      const duration = prefersReducedMotion() ? 0 : presenting ? 600 : 500;
      if (stepIndex === null) {
        fit(undefined, duration);
        return;
      }
      const current = layoutRef.current;
      const box = wrapper.current?.getBoundingClientRect();
      const state = stepRef.current;
      const rect =
        current && state ? (presenting ? presentFocus : stepFocus)(state, current) : null;
      if (!rect || !box) return;
      const options = presenting
        ? { padding: 0.15, maxZoom: 1.6 }
        : { padding: 0.2, maxZoom: 1.25 };
      void flow.setViewport(viewportToFit(rect, box, options), { duration });
    };
    // Entering or leaving presentation resizes the canvas: frame once the new size is in place.
    if (previous?.split(':')[0] !== String(presenting)) {
      requestAnimationFrame(() => requestAnimationFrame(move));
    } else move();
  }, [stepIndex, presenting, fit, flow]);

  // A new trace frames its path.
  useEffect(() => {
    if (traced) fit(new Set(traced.elements), prefersReducedMotion() ? 0 : 500);
  }, [traced, fit]);

  // --- Creating and editing -------------------------------------------------------------------

  const { apply, select } = studioStore.getState();

  /** Adds an element of `kind` centred on a point of the canvas, and selects it. */
  const addElement = useCallback(
    (kind: string, center: { x: number; y: number }) => {
      const current = studioStore.getState().doc;
      if (!current) return;
      const draft = { id: 'x', kind, name: elementVisual(current.type, kind).label };
      const size = elementGeometry(current.type, draft as DiagramElement, theme);
      const at = { x: center.x - size.width / 2, y: center.y - size.height / 2 };
      // Dropped inside a container: put it in there (the innermost one), if the type allows it.
      const container = nodesRef.current
        .filter(
          (n) =>
            n.data.container &&
            !n.data.collapsed &&
            center.x >= n.position.x &&
            center.x <= n.position.x + n.data.width &&
            center.y >= n.position.y &&
            center.y <= n.position.y + n.data.height,
        )
        .sort((a, b) => a.data.width * a.data.height - b.data.width * b.data.height)[0];
      const inside = container ? newElementOps(current, kind, at, container.id) : null;
      if (inside && apply(inside.ops)?.ok) {
        select([inside.id]);
        return;
      }
      const { id, ops } = newElementOps(current, kind, at);
      if (apply(ops)?.ok) select([id]);
    },
    [apply, select, theme],
  );

  const viewCenter = useCallback(() => {
    const box = wrapper.current?.getBoundingClientRect();
    return flow.screenToFlowPosition(
      box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : { x: 0, y: 0 },
    );
  }, [flow]);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      const kind = event.dataTransfer.getData(PALETTE_MIME);
      if (!kind) return;
      event.preventDefault();
      addElement(kind, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }));
    },
    [addElement, flow],
  );

  // Dragging from one element to another: one allowed kind is created right away; with several,
  // a small menu asks which one.
  const [choice, setChoice] = useState<{
    from: string;
    to: string;
    kinds: string[];
    x: number;
    y: number;
  } | null>(null);
  const onConnect = useCallback(
    (connection: Connection) => {
      const current = studioStore.getState().doc;
      if (!current) return;
      const { source: from, target: to } = connection;
      const kinds = allowedRelationKinds(current, from, to);
      if (kinds.length === 0) {
        studioStore.setState({
          message: `No ${current.type} relation can go from '${from}' to '${to}'.`,
        });
        return;
      }
      if (kinds.length === 1) {
        const { id, ops } = newRelationOps(current, kinds[0]!, from, to);
        if (apply(ops)?.ok) select([id]);
        return;
      }
      const a = flow.getInternalNode(from)?.internals.positionAbsolute ?? { x: 0, y: 0 };
      const b = flow.getInternalNode(to)?.internals.positionAbsolute ?? { x: 0, y: 0 };
      const screen = flow.flowToScreenPosition({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      const box = wrapper.current?.getBoundingClientRect();
      setChoice({ from, to, kinds, x: screen.x - (box?.x ?? 0), y: screen.y - (box?.y ?? 0) });
    },
    [apply, select, flow],
  );
  const choose = (kind: string | null) => {
    const current = studioStore.getState().doc;
    if (kind && choice && current) {
      const { id, ops } = newRelationOps(current, kind, choice.from, choice.to);
      if (apply(ops)?.ok) select([id]);
    }
    setChoice(null);
  };

  const actions = useMemo(
    () => ({
      finishRename(id: string, name: string | null) {
        setEditing(null);
        const element = studioStore.getState().doc?.elements.find((e) => e.id === id);
        if (name === null || !element || name.trim() === '' || name === element.name) return;
        apply([{ op: 'updateElement', id, changes: { name: name.trim() } }]);
      },
      startReorder(id: string, event: React.PointerEvent) {
        if (event.button !== 0) return;
        const startY = event.clientY;
        let dragging = false;
        const flowY = (clientY: number) => flow.screenToFlowPosition({ x: 0, y: clientY }).y;
        const onMove = (move: PointerEvent) => {
          if (!dragging && Math.abs(move.clientY - startY) < 6) return;
          dragging = true;
          setReorder({ id, y: flowY(move.clientY) });
        };
        const onUp = (up: PointerEvent) => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          setReorder(null);
          const rows = layoutRef.current?.sequence?.rows;
          if (!dragging || !rows) return;
          const others = rows.filter((row) => row.id !== id);
          const index = others.filter((row) => row.y < flowY(up.clientY)).length;
          const from = rows.findIndex((row) => row.id === id);
          if (index !== from) apply([{ op: 'moveRelation', id, index }]);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      },
      toggleCollapse(id: string) {
        setCollapsed((current) => {
          const next = new Set(current);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        });
      },
    }),
    [apply, flow],
  );

  const onSelectionChange = useCallback(({ nodes, edges }: OnSelectionChangeParams) => {
    const ids = [...nodes.map((n) => n.id), ...edges.map((e) => e.id)];
    if (!sameIds(ids, studioStore.getState().selection)) studioStore.getState().select(ids);
  }, []);

  // Keyboard: + and - zoom, 0 fits everything, 1 is 100%, F fits the selection.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      const state = studioStore.getState();
      if (state.presenting) {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (NEXT_KEYS.has(event.key)) moveStep(1);
        else if (PREVIOUS_KEYS.has(event.key)) moveStep(-1);
        else if (event.key === 'Home') state.setStep(0);
        else if (event.key === 'End') state.setStep((state.doc?.steps?.length ?? 1) - 1);
        else if (event.key === 'l' || event.key === 'L') setLaser((on) => !on);
        else if (event.key === 'Escape' || event.key === 'p' || event.key === 'P')
          state.setPresenting(false);
        else return;
        event.preventDefault();
        return;
      }
      if ((event.key === 'p' || event.key === 'P') && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        state.setPresenting(true);
        return;
      }
      if (editShortcut(event, currentRects)) {
        event.preventDefault();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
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
        case 'Escape':
          if (!studioStore.getState().trace) return;
          studioStore.getState().setTrace(null);
          break;
        case 't':
        case 'T': {
          const { doc: current, selection: ids, setTrace } = studioStore.getState();
          const elements = ids.filter((id) => current?.elements.some((e) => e.id === id));
          if (ids.length !== 2 || elements.length !== 2) return;
          setTrace({ from: elements[0]!, to: elements[1]! });
          break;
        }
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
  }, [flow, fit, currentRects]);

  return (
    <CanvasActionsContext.Provider value={actions}>
      <div
        ref={wrapper}
        className="canvas-wrapper"
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes(PALETTE_MIME)) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
          }
        }}
        onDrop={onDrop}
        // Collaboration: share where the pointer is, in diagram coordinates (a no-op when alone).
        onPointerMove={(event) => {
          if (pointerFrame.current !== null) return;
          const { clientX, clientY } = event;
          pointerFrame.current = requestAnimationFrame(() => {
            pointerFrame.current = null;
            setLocalPointer(flow.screenToFlowPosition({ x: clientX, y: clientY }));
          });
        }}
        onPointerLeave={() => setLocalPointer(null)}
      >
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
          // In sequence diagrams position means order, so boxes don't move freely.
          nodesDraggable={family === 'graph' && !presenting}
          elementsSelectable={!presenting}
          // While presenting, the steps drive the camera: no panning or zooming by hand.
          panOnDrag={!presenting}
          zoomOnScroll={!presenting}
          zoomOnPinch={!presenting}
          snapToGrid
          snapGrid={[8, 8]}
          onNodeDragStop={onNodeDragStop}
          onNodeClick={() => presenting && moveStep(1)}
          onNodeContextMenu={(event, node) => {
            event.preventDefault();
            if (presenting) return;
            const box = wrapper.current?.getBoundingClientRect();
            setMenu({
              id: node.id,
              x: event.clientX - (box?.x ?? 0),
              y: event.clientY - (box?.y ?? 0),
            });
          }}
          onPaneClick={() => (presenting ? moveStep(1) : setMenu(null))}
          onMoveStart={() => setMenu(null)}
          selectionKeyCode="Shift"
          multiSelectionKeyCode={['Shift', 'Control', 'Meta']}
          nodesConnectable={!presenting}
          connectionMode={ConnectionMode.Loose}
          onConnect={onConnect}
          onNodeDoubleClick={(_event, node) => {
            if (presenting) return;
            // C4: double-click zooms into a system or container, or back out of the one you're in.
            if (node.id === focus) {
              const current = studioStore.getState().doc;
              const parent = current?.elements.find((e) => e.id === focus);
              setFocus(parent && 'parent' in parent ? parent.parent : undefined);
              return;
            }
            if (zoomable.has(node.id)) {
              setFocus(node.id);
              return;
            }
            setEditing(node.id);
          }}
          zoomOnDoubleClick={false}
          deleteKeyCode={null}
          minZoom={0.1}
          maxZoom={4}
          onlyRenderVisibleElements
          colorMode={scheme}
          proOptions={{ hideAttribution: true }}
        >
          {!presenting && <Background variant={BackgroundVariant.Dots} gap={16} size={1} />}
          <ViewportPortal>
            <PeerLayer layout={layout ?? null} />
            {extras && (
              <svg className="ds-extras" width="1" height="1" aria-hidden="true">
                <g dangerouslySetInnerHTML={{ __html: extras }} />
              </svg>
            )}
            {reorder && layout && (
              <div
                className="ds-guide ds-guide-y ds-reorder-guide"
                style={{ top: reorder.y, left: layout.bounds.x, width: layout.bounds.width }}
              />
            )}
            {guides.map((guide, i) => (
              <div
                key={i}
                className={`ds-guide ds-guide-${guide.axis}`}
                style={
                  guide.axis === 'x'
                    ? { left: guide.at, top: guide.from, height: guide.to - guide.from }
                    : { top: guide.at, left: guide.from, width: guide.to - guide.from }
                }
              />
            ))}
          </ViewportPortal>
          {!presenting && (
            <MiniMap pannable zoomable nodeStrokeWidth={2} style={{ width: 160, height: 100 }} />
          )}
          <Controls
            showInteractive={false}
            showFitView={false}
            style={presenting ? { display: 'none' } : undefined}
          >
            <ControlButton
              onClick={() => fit(undefined, 200)}
              title="Fit to screen (0)"
              aria-label="Fit to screen"
            >
              ⤢
            </ControlButton>
          </Controls>
        </ReactFlow>
        {presenting ? (
          <PresentationOverlay laser={laser} />
        ) : (
          <>
            <Palette onAdd={(kind) => addElement(kind, viewCenter())} />
            <StepPlayer />
            {trace && <TraceBar trace={trace} path={traced} />}
            {doc?.type === 'c4' && <C4Breadcrumb doc={doc} focus={focus} onFocus={setFocus} />}
          </>
        )}
        {menu && (
          <ElementMenu
            id={menu.id}
            x={menu.x}
            y={menu.y}
            rects={currentRects}
            onRename={() => setEditing(menu.id)}
            onClose={() => setMenu(null)}
          />
        )}
        {choice && (
          <div className="kind-menu" style={{ left: choice.x, top: choice.y }} role="menu">
            <div className="kind-menu-title">
              Relation from {choice.from} to {choice.to}
            </div>
            {choice.kinds.map((kind) => (
              <button key={kind} role="menuitem" onClick={() => choose(kind)}>
                {relationVisual(studioStore.getState().doc!.type, kind).label}
              </button>
            ))}
            <button role="menuitem" onClick={() => choose(null)}>
              Cancel
            </button>
          </div>
        )}
      </div>
    </CanvasActionsContext.Provider>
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
