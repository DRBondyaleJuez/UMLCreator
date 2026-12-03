# 0003 — React Flow as the editor canvas

- Status: Accepted
- Date: 2026-12-02

## Context

The studio needs an infinite canvas with fast pan and zoom, a minimap, custom shapes per element kind
(class boxes, decision diamonds, actors, database cylinders), and connections between handles. The
canvas must look the same as the SVG export and must not own the diagram state: every change goes
through `core.applyOps`.

## Decision

Use **React Flow** (`@xyflow/react`, MIT licence) in a **Vite + React** app. Nodes and edges are
plain React components styled with the theme tokens from `packages/render`. Positions come from
`packages/layout` (ELK) plus pinned positions in the file. React Flow is a view: its change events
are translated into core operations.

## Alternatives considered

- **tldraw**: excellent freeform canvas with an agent starter kit, but needs a licence key in
  production and is built around freeform shapes rather than typed graphs.
- **Excalidraw**: great hand-drawn look, but freeform, and its own scene format would compete with
  our file.
- **Svelte + Svelte Flow**: same authors and model as React Flow, smaller bundles, but a smaller
  ecosystem.
- **Own canvas (SVG or Canvas 2D)**: full control, but pan/zoom, selection, handles and minimap would
  take weeks.

## Consequences

- Pan, zoom, minimap, selection and connection handling come built in.
- Diagram types that aren't graphs (sequence, Gantt) still render as React Flow nodes, positioned by
  our own layouts in `packages/layout`.
- Canvas and SVG renderer must share theme tokens and shape geometry so they stay visually identical;
  snapshot tests (task 2.5) guard this.
- Performance target: smooth zoom with 200 nodes (task 3.2).
