# Diagram Studio roadmap

Source: the doc "Diagram Studio: Prompt, Primer & Roadmap" (sections 4 to 7), adjusted to the examples
document _Introducción a UML_ (see [reference/uml-examples.md](reference/uml-examples.md)).
The brief is in [brief.md](brief.md).

**Status:** phases 0–4 done (branches `phase-0-foundations`, `phase-1-core-model`,
`phase-2-layout-render`, `phase-3-human-editor`, `phase-4-agent-connection`); tag `v0.1.0` once
phase 2 merges and `v0.2.0` once phase 4 merges. Next task: **5.1 Use case and component diagrams**.

## What changed after reading the examples PDF

The doc's roadmap was written before the examples document arrived. The PDF shows five diagrams of one
online shop (use case, process, sequence, class, component) and compares Mermaid, draw.io, PlantUML and
Lucidchart. So:

1. **The five PDF diagrams are the acceptance set.** Phase 5 now ends when all five reproduce from
   `.diagram.yaml` files. They're transcribed as Mermaid in the reference file.
2. **Examples use the PDF's shop.** Task 1.5 ships `flowchart-devolucion` (returns process) and
   `class-tienda-pedidos` (Cliente, Pedido, ItemPedido, Producto) instead of a generic order service.
3. **Phase 5 is reordered.** The PDF's types come first: use case + component (5.1), then sequence (5.2).
   The other UML and docs types follow.
4. **Mermaid interop moves up** from 8.4 to 5.7. The PDF draws its diagrams in Mermaid and lists it
   first among tools, and GitHub renders it natively. PlantUML and draw.io interop stay in 8.4.
5. **Spanish text is a test case.** Labels like `¿Dentro de 30 días?` must survive YAML round-trips,
   layout text measurement and SVG/PNG export (tasks 1.2, 2.2, 2.3).
6. **Boxes size to their text.** The PDF's class diagram clips names ("Pedidc"); task 2.3 makes that a
   done-when criterion.

## Prerequisites (before task 0.1)

| Tool        | Status                                                  |
| ----------- | ------------------------------------------------------- |
| Node.js     | v22.12.0 installed                                      |
| git         | repo initialised, remote `origin` on GitHub             |
| pnpm        | 9.15.0, installed with `npm install -g pnpm@9.15.0`     |
| GitHub repo | `DRBondyaleJuez/UMLCreator`; CI runs once branches push |

## Stack

TypeScript everywhere, in one pnpm monorepo, with React + React Flow for the editor, ELK.js for layout,
Zod for the schema, and the official TypeScript MCP SDK for the agent side. Plain HTML/CSS/JS would do
for one diagram, but four programs (editor, CLI, MCP server, embed viewer) must agree on one file format;
shared types make a format mistake break the build instead of a diagram. The "each diagram is a mini
project" idea survives as the self-contained HTML export (7.1).

| Layer               | Choice                                     | Why                                                                     | Alternative                                            |
| ------------------- | ------------------------------------------ | ----------------------------------------------------------------------- | ------------------------------------------------------ |
| Language            | TypeScript (strict)                        | One language for UI, CLI, MCP server and embed; shared types            | Plain JS: faster start, no type safety across packages |
| Repo                | pnpm workspaces monorepo                   | Packages share `core` without publishing to npm                         | Separate repos: harder to keep in sync                 |
| Schema & validation | Zod → JSON Schema                          | One definition validates files, MCP tool inputs and editor autocomplete | Hand-written JSON Schema + Ajv                         |
| File format         | YAML on disk                               | Readable, supports comments, clean diffs                                | JSON (noisier diffs) or own DSL (most work)            |
| Editor app          | Vite + React                               | Fast dev server, largest ecosystem                                      | Svelte + Svelte Flow                                   |
| Canvas              | React Flow (MIT)                           | Nodes are React components; pan, zoom, minimap built in                 | tldraw (licensed for production), Excalidraw           |
| Auto-layout         | ELK.js                                     | Layered layout with nesting and ports; browser and Node                 | dagre (no nesting)                                     |
| Special layouts     | Own code                                   | Sequence, Gantt and mind maps aren't graph layouts                      | —                                                      |
| Animation           | Motion in UI; CSS/SVG animation in exports | Exports animate with no JavaScript                                      | GSAP                                                   |
| Source editor       | CodeMirror 6 + YAML + schema               | Light, validates as you type                                            | Monaco                                                 |
| PNG export          | resvg-js (SVG → PNG)                       | Fast, no browser needed in CI                                           | Playwright screenshots                                 |
| Agent side          | MCP TypeScript SDK + CLI + SKILL.md        | Works in Claude Code, Claude Desktop, later claude.ai                   | Skill + CLI only                                       |
| Tests               | Vitest + Playwright                        | Unit tests plus visual snapshots                                        | Jest                                                   |

```text
diagram-studio/
├─ packages/
│  ├─ core/         # schema, YAML I/O, validation, edit operations (no UI)
│  ├─ layout/       # ELK + sequence/timeline/tree layouts
│  ├─ render/       # model + layout → SVG (browser and Node), themes
│  ├─ cli/          # dstudio validate | render | ops | export
│  ├─ mcp-server/   # MCP tools and resources wrapping core + render
│  └─ embed/        # <diagram-view> web component + iframe viewer
├─ apps/
│  ├─ studio/       # the editor (Vite + React + React Flow)
│  └─ site/         # gallery / docs site (later)
├─ skills/diagram-studio/SKILL.md
├─ examples/        # one .diagram.yaml per diagram type
└─ docs/            # brief.md, roadmap.md, format.md, reference/, adr/
```

**Key design rule:** every change goes through `core`'s edit operations. A drag in the editor, a CLI
command and an MCP tool call all become the same operation, so humans and agents never drift apart.

## The diagram file

Each diagram is one `*.diagram.yaml` file. Every image, HTML page and embed is generated from it.

- **Stable, readable IDs** (`item-pedido`, not `node_83`). Relations, steps and pins refer to IDs.
- **Meaning apart from layout.** `elements` and `relations` say what exists; `layout.pinned` stores only
  boxes a human moved. Moving one box changes one line.
- **Deterministic writing.** Fixed key order; saving an unchanged file changes nothing in git.
- **Versioned schema.** `version: 1` plus migrations.
- **`$schema` line** so VS Code autocompletes and validates.
- **Animation is data.** `steps` list what to show and highlight. No code in the file.
- **Exports carry their source.** `x.diagram.svg` embeds the YAML so it can be reopened.

Example, using the PDF's class diagram with a three-step storyboard (this is
[examples/class-tienda-pedidos.diagram.yaml](../examples/class-tienda-pedidos.diagram.yaml);
every field is explained in [format.md](format.md)):

```yaml
# Order domain model ("Diagrama de Clases" slide of the course PDF "Introducción a UML").

$schema: ../packages/core/schema/v1.json
version: 1
id: tienda-pedidos-clases
type: class
title: Tienda online – modelo de pedidos
description: Cómo se relacionan clientes, pedidos, líneas de pedido y productos.

elements:
  - id: cliente
    kind: class
    name: Cliente
    attributes: ['+id: String', '+nombre: String', '+email: String', '+telefono: String']
    methods: ['+registrarse()', '+actualizarPerfil()']
  - id: pedido
    kind: class
    name: Pedido
    attributes: ['+id: String', '+fecha: Date', '+total: Double', '+estado: String']
    methods: ['+calcularTotal()', '+cambiarEstado()']
  - id: item-pedido
    kind: class
    name: ItemPedido
    attributes: ['+cantidad: Integer', '+precioUnitario: Double']
    methods: ['+calcularSubtotal()']
  - id: producto
    kind: class
    name: Producto
    attributes:
      ['+id: String', '+nombre: String', '+precio: Double', '+stock: Integer', '+categoria: String']
    methods: ['+actualizarStock()', '+aplicarDescuento()']

relations:
  - id: cliente-realiza-pedido
    kind: association
    from: cliente
    to: pedido
    label: realiza
    multiplicity: { from: '1', to: '0..*' }
  - id: pedido-contiene-items
    kind: composition
    from: pedido
    to: item-pedido
    label: contiene
    multiplicity: { from: '1', to: '1..*' }
  - id: item-incluye-producto
    kind: association
    from: item-pedido
    to: producto
    label: incluye
    multiplicity: { from: '1', to: '1' }

style:
  theme: default
  legend: true

layout:
  engine: elk-layered
  direction: down
  pinned:
    producto: { x: 480, y: 120 }

steps:
  - show: [cliente]
    note: Todo empieza con un Cliente.
  - show: [pedido, cliente-realiza-pedido]
  - show: [item-pedido, producto, pedido-contiene-items, item-incluye-producto]
    highlight: [pedido-contiene-items]
```

The agent never writes this YAML by hand: it calls `apply_ops` with small JSON operations such as
`{ "op": "addElement", "element": { "id": "devolucion", "kind": "class", "name": "Devolucion" } }`,
and `core` validates each operation and writes the file.

## How to work through it

One subtask per Claude Code session: plan, build, verify, commit.

- **Git rhythm.** One branch per phase (`phase-2-layout-render`), one commit per subtask with the
  message given, one pull request per phase that CI must pass. Tag `v0.1.0`, `v0.2.0`, `v1.0.0` at the
  release gates.
- **Session preamble.** Paste before any subtask prompt:

```text
Read CLAUDE.md and docs/roadmap.md. We are doing task [X.Y] only. First use plan mode: list the files you'll create or change and any decision I should make. After I approve, implement it, run lint, typecheck and tests, and tell me exactly how to verify it myself (commands or clicks). Explain any new concept in 2–3 sentences. Then commit with the message given in the roadmap, tick the task in docs/roadmap.md, and stop.
```

## Phases at a glance

| Phase                        | Track            | Ends with                                                            | Release |
| ---------------------------- | ---------------- | -------------------------------------------------------------------- | ------- |
| 0 Foundations                | —                | Repo + CI green                                                      |         |
| 1 Core model and file format | Core             | PDF flowchart + class files load, validate, edit, save byte-for-byte |         |
| 2 Layout and rendering       | Core, Export     | `dstudio render` writes SVG/PNG                                      | v0.1    |
| 3 Human editor MVP           | Human UI         | Build the class example from scratch in the studio                   |         |
| 4 Agent connection           | Agent            | Claude draws, you see it live in the studio                          | v0.2    |
| 5 Full diagram coverage      | Core, UI, Export | All five PDF diagrams reproduce; Mermaid interop                     |         |
| 6 Animation and storytelling | UI, Export       | 3-step story, animated SVG                                           |         |
| 7 Export, embed, publish     | Export           | Shareable URL + embed                                                | v1.0    |
| 8 Beyond v1.0                | any              | MCP App, remote MCP, importers, interop, collaboration               |         |

---

## Phase 0 — Foundations

Goal: an empty but well-organised repo that Claude Code understands. Exit: `pnpm test` passes in CI.

### [x] 0.1 Scaffold the monorepo

Create the workspace and package skeletons so every later task has a home.
**Done when:** `pnpm build`, `pnpm lint` and `pnpm test` all pass locally, and the folder is a git repo.

```text
Initialise a git repository in this folder (main branch, .gitignore for Node). Set up a pnpm workspace monorepo in strict TypeScript with packages core, layout, render, cli, mcp-server and embed under packages/, and a Vite + React app under apps/studio. Add a shared tsconfig base, ESLint + Prettier and Vitest. Give each package one exported placeholder function with one passing test. Keep the existing docs/ and CLAUDE.md. Explain each config file in a short comment, because I'm learning.
```

**Commit:** `chore: scaffold pnpm monorepo with TypeScript tooling`

### [x] 0.2 Add ADRs (CLAUDE.md and roadmap already drafted)

Give every future session the same context: rules, commands, and the decisions already made.
**Done when:** CLAUDE.md and docs/roadmap.md are committed, and three ADRs exist.

```text
CLAUDE.md, docs/brief.md, docs/roadmap.md and docs/reference/uml-examples.md already exist; review them for consistency with the scaffold from 0.1 and fix any mismatched commands or paths. Add docs/adr/ with three short Architecture Decision Records: 0001 TypeScript monorepo, 0002 YAML diagram files validated by Zod, 0003 React Flow as the editor canvas. Each ADR has context, decision, alternatives and consequences.
```

**Commit:** `docs: add CLAUDE.md, roadmap and first architecture decisions`

### [x] 0.3 Continuous integration

Catch breakage on every push so you can trust each commit.
**Done when:** a pull request shows green lint, typecheck and test checks.

```text
Add a GitHub Actions workflow that runs on pushes and pull requests: install with pnpm (with cache), then lint, typecheck and test all packages. Keep it under 5 minutes. Add a status badge to the README.
```

**Commit:** `ci: add lint, typecheck and test workflow`

## Phase 1 — Core model and file format

Track: Core. Goal: the contract every other part depends on. Exit: the PDF's flowchart and class
examples load, validate, edit and save back byte-for-byte.

### [x] 1.1 Define the diagram schema

One Zod definition of a diagram document, with a variant per diagram type. Start with `flowchart` and `class`.
**Done when:** TypeScript types are inferred from the schema and tests cover valid and invalid documents.

```text
In packages/core, define a versioned Zod schema for diagram documents as described in docs/roadmap.md ("The diagram file"): version, id, type, title, description, elements, relations, style, layout (engine, direction, pinned positions) and steps. Use a discriminated union on `type`, starting with flowchart (start/end, process, decision, io; edges with optional labels such as "Sí"/"No") and class (class boxes with stereotype, attributes, methods; association, composition, aggregation, inheritance, dependency with multiplicities). Export the inferred TypeScript types. Write tests for valid examples and for common mistakes.
```

**Commit:** `feat(core): define versioned diagram schema with Zod`

### [x] 1.2 Deterministic YAML read/write

Load and save with fixed key order and formatting, so git diffs stay minimal.
**Done when:** a round-trip test reproduces every example file exactly, including Spanish accented text.

```text
Add readDiagram(text) and writeDiagram(doc) to packages/core using the `yaml` library. Output must be deterministic: a fixed key order per object type, stable list order, and consistent quoting and indentation. Preserve a leading comment block. Files are UTF-8; text like "¿Dentro de 30 días?" must round-trip unchanged. Add round-trip tests over every file in examples/ asserting the output equals the input byte-for-byte.
```

**Commit:** `feat(core): add deterministic YAML read and write`

### [x] 1.3 Validation with actionable errors

Catch duplicate IDs, dangling references and invalid relation kinds, with messages humans and agents can act on.
**Done when:** each error has a path, a message and a suggested fix.

```text
Add validateDiagram(doc) in packages/core returning a list of issues { severity, path, message, fix }. Check: schema errors, duplicate ids, relations or steps pointing to unknown ids, relation kinds not allowed between those element kinds, and pinned positions for missing elements. Write messages an AI agent can act on, e.g. "relation 'r1' targets 'prodcto', which doesn't exist. Did you mean 'producto'?". Test every rule.
```

**Commit:** `feat(core): validate references and report actionable errors`

### [x] 1.4 Edit operations shared by UI and agents

Pure functions that change a document; the studio, CLI and MCP server all use them; each returns its inverse for undo.
**Done when:** every operation is tested, including undo.

```text
In packages/core, add a JSON-serialisable operation type (addElement, updateElement, removeElement, addRelation, updateRelation, removeRelation, pin, unpin, setStyle, addStep, updateStep, removeStep) and applyOps(doc, ops) that returns { doc, inverseOps, issues }. Removing an element also removes its relations, step references and pins. Operations must be pure and validated. Add tests, including apply-then-inverse returning the original document.
```

**Commit:** `feat(core): add pure edit operations with undo support`

### [x] 1.5 JSON Schema and the PDF examples

Publish a JSON Schema generated from Zod, and the first two examples from the PDF.
**Done when:** VS Code autocompletes an example file and CI checks the schema is up to date.

```text
Generate a JSON Schema from the Zod schema into packages/core/schema/v1.json with a build script, and fail CI if it's stale. Create examples/flowchart-devolucion.diagram.yaml (the returns process, diagram 2 in docs/reference/uml-examples.md) and examples/class-tienda-pedidos.diagram.yaml (the example in docs/roadmap.md, diagram 4 in the reference), each with a $schema line. Add a short docs/format.md explaining every field.
```

**Commit:** `feat(core): publish JSON Schema and example diagrams`

## Phase 2 — Layout and rendering (release v0.1)

Tracks: Core, Export. Goal: turn a file into a good-looking SVG with no UI. Exit:
`dstudio render examples/class-tienda-pedidos.diagram.yaml` writes a clean SVG and PNG.

### [x] 2.1 Visual language and themes

Map each element kind to shape, colour family, border and line style, with light/dark themes and an auto legend.
**Done when:** a theme file and a legend renderer exist, and colours pass WCAG contrast checks.

```text
In packages/render, create design tokens as CSS variables and a TypeScript theme object: a neutral palette, 8 categorical colours, status colours, type scale, spacing, corner radius and stroke widths, each in light and dark. Map every element kind and relation kind for flowchart and class to shape, fill, border and line style (e.g. composition = filled diamond, dependency = dashed arrow, decision = diamond). Add a legend generator that lists only the kinds used in a diagram. Check text contrast with a test.
```

**Commit:** `feat(render): add theme tokens, visual language and legend`

### [x] 2.2 Auto-layout with ELK

Place boxes automatically with ELK's layered algorithm, respecting pinned boxes.
**Done when:** the same input always gives the same positions, and pinned nodes stay put.

```text
In packages/layout, add layoutGraph(doc, sizes) using elkjs with the layered algorithm, supporting direction (down, right), nested groups and edge labels. Measure node sizes from the theme (text width estimate plus padding, correct for accented characters). Respect layout.pinned by fixing those nodes. Return positions, sizes and routed edge points. Results must be deterministic. Add tests and a small benchmark for 200 nodes.
```

**Commit:** `feat(layout): add ELK layered auto-layout with pinned nodes`

### [x] 2.3 SVG renderer for graph diagrams

A pure function from document plus layout to an SVG string, for Node and the browser.
**Done when:** both PDF examples render correctly with the legend, and no class name or label is clipped.

```text
In packages/render, add renderSvg(doc, layout, { theme, legend }) returning a standalone SVG string with no DOM dependency. Draw flowchart shapes (start/end, process, decision, IO) and UML class boxes (name, stereotype, attribute and method compartments), with arrowheads per relation kind, multiplicities at edge ends, and edge labels that never overlap a line. Boxes must grow to fit their text (the PDF's own render clips "Pedido" and "Producto"; ours must not). Give every element a data-id attribute matching its id. Use theme CSS variables with a fallback inline style block so the SVG looks right anywhere.
```

**Commit:** `feat(render): render flowchart and class diagrams to SVG`

### [x] 2.4 CLI: validate and render

The first usable tool, for you, for CI and for agents.
**Done when:** `dstudio validate` prints readable issues, and `dstudio render` writes SVG and PNG.

```text
In packages/cli, build a `dstudio` command (commander) with: `validate <files...>` printing issues with file:path and a non-zero exit code on errors, and `render <file> --format svg|png --theme light|dark --out <path>`, with PNG made via @resvg/resvg-js (embed a font that covers Spanish characters). Add `--json` to every command for machine-readable output. Write tests that run the CLI on the examples.
```

**Commit:** `feat(cli): add validate and render commands`

### [x] 2.5 Visual snapshot tests

Lock in the look of every example to catch regressions.
**Done when:** changing a colour on purpose makes a test fail with a clear diff.

```text
Add snapshot tests that render every file in examples/ to SVG and compare against committed snapshots, plus a Playwright test that rasterises them and compares images with a small tolerance. Document how to update snapshots on purpose in CONTRIBUTING.md.
```

Done with resvg + pixelmatch instead of Playwright ([ADR 0005](adr/0005-visual-tests-with-resvg.md)); browser tests arrive with the studio in phase 3.

**Commit:** `test(render): add visual snapshot tests for examples`

## Phase 3 — Human editor MVP

Track: Human UI. Goal: open a diagram file, edit it on a canvas, save it back. Exit: you can build the
class example from scratch in the studio, and the saved file passes validation.

### [x] 3.1 Studio shell with open and save

**Done when:** you can open a folder, pick a diagram, and save changes to disk.

```text
In apps/studio, build the app shell: top toolbar, left file list, centre canvas placeholder, right inspector, collapsible bottom source panel. Use the File System Access API to open a local folder and list *.diagram.yaml files, with a fallback upload/download for browsers without it. Load files with core.readDiagram and save with core.writeDiagram. Keep state in a small Zustand store whose only mutations are core.applyOps.
```

**Commit:** `feat(studio): add app shell with folder open and save`

### [x] 3.2 Interactive canvas

**Done when:** zoom stays smooth with 200 nodes, and the minimap and fit-to-screen work.

```text
Render the loaded diagram with @xyflow/react. Create custom node components per element kind (flowchart shapes, UML class box) and custom edges per relation kind, all using the theme tokens from packages/render so canvas and export look identical. Positions come from packages/layout. Add pan and zoom (wheel, pinch, +/- keys, 0 = fit, 1 = 100%), a minimap, zoom controls, and a zoom-to-selection shortcut. Profile with 200 nodes.
```

**Commit:** `feat(studio): render diagrams on an interactive canvas`

### [x] 3.3 Create and edit elements

**Done when:** every edit appears in the file and validation errors show on the canvas.

```text
Add a palette showing the element kinds of the current diagram type. Drag from the palette to create an element, and drag between handles to create a relation (only allowed kinds; offer a choice when several fit). Double-click to edit names inline. The inspector edits every field of the selected item, with forms generated from the Zod schema. Every change must go through core.applyOps. Show validation issues as badges on the affected items and in a problems list.
```

**Commit:** `feat(studio): create and edit elements via palette and inspector`

### [x] 3.4 Undo, autosave and pinning

**Done when:** undo/redo covers every action, and autosave never loses work.

```text
Implement undo/redo using the inverse operations from core.applyOps (Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z), grouping drags into one step. Dragging a node pins it in layout.pinned, with snapping and alignment guides. Add a 'Re-layout' button that clears pins and an 'Unpin' context-menu item. Add debounced autosave (1 s) with a visible saved/unsaved indicator, and keyboard shortcuts for delete, duplicate, select all and align.
```

**Commit:** `feat(studio): add undo/redo, autosave and pin-on-drag`

### [x] 3.5 Synced source editor

**Done when:** edits in either panel update the other within 300 ms, and invalid YAML never corrupts the canvas.

```text
Add a CodeMirror 6 editor in the bottom panel showing the current file, with YAML highlighting, schema-based autocomplete and inline validation from core. Text edits are parsed (debounced 300 ms) and, if valid, replace the document; if invalid, show the errors and keep the last valid canvas. Selecting an element on the canvas highlights its YAML block, and the reverse.
```

**Commit:** `feat(studio): add synced source editor with schema validation`

## Phase 4 — Agent connection (release v0.2)

Track: Agent (plus live reload in the studio). Goal: Claude creates and edits diagrams, checks its own
render, and you see changes live. Exit: in Claude Code, "diagram this repo's packages" produces a valid
file that appears in the open studio.

### [x] 4.1 Agent-friendly CLI

**Done when:** an agent can describe, edit and render a diagram using only CLI commands.

```text
Extend packages/cli with: `dstudio types` (diagram types and their element and relation kinds), `dstudio schema [type]` (JSON Schema), `dstudio describe <file>` (compact JSON summary: ids, kinds, names, relations), `dstudio new <file> --type <type> --title <t>`, and `dstudio ops <file> --ops <json|@file>` (applies core operations, prints issues, writes the file). All output JSON with --json. Errors must say exactly how to fix them.
```

**Commit:** `feat(cli): add JSON commands for agents`

### [x] 4.2 Claude Code skill

**Done when:** a fresh Claude Code session in another repo produces a good diagram using only the skill.

```text
Create skills/diagram-studio/SKILL.md with frontmatter (name, description that says when to use it) and a body covering: when to make which diagram type, the file format (link to docs/format.md), the CLI commands, naming and ID rules, the loop 'describe → ops → validate → render PNG → look at the image → fix', and quality rules (max ~25 nodes per diagram, split big systems into views, meaningful labels, use steps to tell a story). Add 2 worked examples. Add an install command `dstudio install-skill --dir <path>`.
```

**Commit:** `feat(agent): add Claude Code skill for diagram authoring`

### [x] 4.3 MCP server (stdio)

**Done when:** MCP Inspector lists the tools, and a diagram can be built through it end to end.

```text
In packages/mcp-server, build an MCP server with the official TypeScript SDK over stdio, targeting the current spec. Tools (Zod input schemas, clear descriptions): list_types, get_schema, list_diagrams, read_diagram, create_diagram, apply_ops, validate, auto_layout, render_png (returns the image so the model can see it), export (svg|png|html). Resources: the JSON Schema, examples, and each diagram in the workspace folder. One prompt: 'diagram-this-repo'. Restrict file access to a configured workspace root. Document setup for Claude Code (`claude mcp add`) and Claude Desktop.
```

**Commit:** `feat(mcp): add stdio MCP server exposing diagram tools`

### [x] 4.4 Live reload in the studio

**Done when:** a CLI or MCP edit shows in the studio within 1 second, with changed items briefly highlighted.

```text
Add a small local dev server (packages/cli: `dstudio studio <folder>`) that serves apps/studio, watches *.diagram.yaml files with chokidar, and pushes changes over WebSocket. On an external change, the studio merges the new document and, if you have unsaved edits, shows a choice instead of overwriting. Highlight added or changed elements for 2 seconds with an 'edited by agent' badge.
```

**Commit:** `feat(studio): live-reload diagrams changed on disk`

### [x] 4.5 End-to-end agent scenario

**Done when:** a documented script reproduces Claude diagramming this repo, and the result passes validation.

```text
Write docs/agent-e2e.md: a step-by-step scenario where Claude Code, using the MCP server, creates a component diagram of this monorepo's packages and their dependencies, renders it, inspects the image and fixes one issue. Add an automated test that drives the MCP server with a scripted client running the same tool calls and asserts the final file is valid and contains the 6 packages.
```

**Commit:** `test(mcp): add end-to-end agent scenario`

## Phase 5 — Full diagram coverage

Tracks: Core, Human UI, Export. Goal: every diagram type in the brief, the PDF's five first. Build by
layout family: graph-like diagrams share ELK; sequence, timeline and tree diagrams each need their own
layout. Exit: **all five diagrams in docs/reference/uml-examples.md reproduce** in studio and CLI, one
example per type exists, and the Mermaid sources in the reference import.

Template prompt for each graph type (fill in the brackets):

```text
Add the [type] diagram type end to end: schema variant in core (element kinds, relation kinds, allowed connections), validation rules, theme mapping in render (shapes, colours, line styles), canvas node and edge components in studio, palette entries, layout preset, an example file in examples/, and snapshot tests. Follow the existing flowchart and class implementations exactly.
```

### [x] 5.1 Use case and component diagrams (from the PDF)

Use case: actors outside a system boundary, use cases as ellipses, associations, include/extend.
Component: components, database cylinders, nested groups, dependencies crossing group borders.
**Done when:** examples/usecase-tienda.diagram.yaml and examples/component-tienda.diagram.yaml match
diagrams 1 and 5 of the reference, and groups collapse/expand in the studio.

```text
Using the template prompt in docs/roadmap.md phase 5, add the usecase and component diagram types. Reproduce diagrams 1 and 5 from docs/reference/uml-examples.md as examples/usecase-tienda.diagram.yaml and examples/component-tienda.diagram.yaml. Use case needs actor (stick figure), usecase (ellipse) and system boundary elements, with association, include and extend relations. Component needs component, database (cylinder), external system and nested group elements, laid out with ELK hierarchy. Groups collapse and expand in the studio.
```

**Commit:** `feat: add use case and component diagrams`

### [x] 5.2 Sequence diagrams (from the PDF)

Its own layout: lifelines across, messages down, activation bars, fragments (alt, loop, opt, par).
**Done when:** examples/sequence-checkout.diagram.yaml matches diagram 3 of the reference, a variant with
an `alt` fragment (payment declined) renders, and messages can be reordered by drag.

```text
In packages/layout, add a sequence layout: participants as columns ordered by first appearance (overridable), messages as rows in document order, sync calls as solid arrows and replies as dashed arrows, activation bars from call/return pairs, and fragments (alt/else, loop, opt, par) as labelled boxes spanning rows. Then add the sequence type end to end using the template, with drag-to-reorder for messages in the studio. Reproduce diagram 3 from docs/reference/uml-examples.md as examples/sequence-checkout.diagram.yaml, plus a second step-by-step variant with an alt fragment for "pago rechazado".
```

**Commit:** `feat: add sequence diagrams with dedicated layout`

### [x] 5.3 Activity and state machine diagrams

Activity diagrams with swimlanes, forks and joins; state machines with nested and composite states.
**Done when:** swimlanes and nested states render correctly (e.g. the returns process split into Cliente / Tienda lanes).

Prompt: the template, with `[type]` = activity, then state machine.
**Commit:** `feat: add activity and state machine diagrams`

### [x] 5.4 Package, deployment and object diagrams

Graph layouts with nesting (packages inside packages, nodes inside servers).
**Done when:** nested groups lay out cleanly in all three examples.

Prompt: the template, with `[type]` = package, deployment, object.
**Commit:** `feat: add package, deployment and object diagrams`

### [x] 5.5 ER and C4 diagrams

ER with crow's-foot notation; C4 context, container and component views as zoom levels of one model.
**Done when:** C4 drill-down works across three levels (double-click a container).

Prompt: the template, with `[type]` = er, then c4; add double-click drill-down between C4 levels.
**Commit:** `feat: add ER and C4 diagrams with drill-down`

### [x] 5.6 Timeline and mind map diagrams

Timeline/Gantt (time axis to scale, milestones, dependencies) and mind maps (radial or left-right tree), each with its own layout.
**Done when:** a project timeline and a mind map render and stay readable when zoomed out.

Prompt: the template, with a dedicated layout in packages/layout for each.
**Commit:** `feat: add timeline and mind map diagrams`

### [x] 5.7 Mermaid import and export (moved up from 8.4)

The PDF draws in Mermaid and GitHub renders it natively, so this is the main interop target.
**Done when:** the five Mermaid sources in docs/reference/uml-examples.md import to valid diagrams, and
flowchart, class and sequence diagrams export back to Mermaid that GitHub renders.

```text
Add `dstudio import mermaid <file.mmd|.md>` and `dstudio export <file> --format mermaid`. Import flowchart (including subgraphs, used for use case and component views), classDiagram and sequenceDiagram into normal .diagram.yaml files with readable ids derived from labels (slugified, accents removed: "Añadir al carrito" -> anadir-al-carrito). Export the same three types back. Test with every Mermaid block in docs/reference/uml-examples.md, and report unsupported syntax as validation issues instead of failing silently.
```

**Commit:** `feat(interop): import and export Mermaid diagrams`

## Phase 6 — Animation and storytelling

Tracks: Human UI, Export. Goal: diagrams that explain step by step. Exit: you present the class example
as a 3-step story, then export it as an animated SVG.

### [x] 6.1 Step player

**Done when:** next and previous step work, and a step editor records steps from the current selection.

```text
In apps/studio, add a step player bar: previous/next, step counter, and the step's note as a caption. Each step's show/highlight lists drive element visibility (fade and scale in with Motion), and non-highlighted items dim to 30%. Add 'Add step from selection' and drag-to-reorder steps in a side panel, all via core operations. Respect prefers-reduced-motion.
```

**Commit:** `feat(studio): play and edit diagram steps`

### [x] 6.2 Flow and emphasis effects

**Done when:** effects are set per relation or per step, and work in canvas and SVG alike.

```text
Add optional animation properties to relations and steps in the schema: flow (animated dash direction and speed), pulse, and highlightPath (from, to). Implement them as CSS animations shared by the canvas and the SVG renderer, so exports animate without JavaScript. Add a 'Trace path' tool in the studio that highlights the shortest path between two selected elements.
```

**Commit:** `feat(render): add flow, pulse and path-highlight animations`

### [x] 6.3 Presentation mode

**Done when:** arrow keys step through, and the camera move is smooth and never disorienting.

```text
Add presentation mode (P key): fullscreen, UI hidden, arrow keys and clicks step through steps. On each step, animate the React Flow viewport to fit the step's shown and highlighted elements with padding (ease-in-out, ~600 ms). Show the step note as a large caption, and add an optional laser-pointer cursor.
```

**Commit:** `feat(studio): add presentation mode with camera moves`

### [x] 6.4 Animated SVG export

**Done when:** the exported SVG plays in Chrome, Firefox and Safari, and on GitHub.

```text
Add `dstudio export <file> --format animated-svg --interval 2000` and a studio menu item. Render each step's state into one SVG with CSS keyframe animations cycling through the steps (no JavaScript, so GitHub displays it). Include a static fallback frame for viewers that block animation.
```

**Commit:** `feat(export): export animated SVG of diagram steps`

## Phase 7 — Export, embed and publish (release v1.0)

Track: Export. Goal: diagrams go anywhere. Exit: a diagram from a public GitHub repo opens at a
shareable URL and embeds in another page.

### [x] 7.1 Self-contained interactive HTML

**Done when:** the file opens from disk with no server and no network.

```text
Create a lightweight read-only viewer bundle in packages/embed (no editing code) and add `dstudio export <file> --format html` that inlines the viewer JS, CSS and the diagram document into a single HTML file. Features: pan and zoom, fit, hover tooltips with element descriptions, step player, light/dark toggle, and a 'Download source' button. Target under 300 KB.
```

**Commit:** `feat(export): export self-contained interactive HTML`

### [ ] 7.2 Embeddable viewer

**Done when:** both the web component and the iframe work in a plain HTML page and in a Markdown docs site.

```text
Publish a <diagram-view src="..." theme="auto" steps controls> web component from packages/embed, using Shadow DOM for style isolation. Add an /embed route in the hosted viewer that accepts ?src=<url to a .diagram.yaml> and renders full-bleed for iframes, with postMessage events for step changes. Document both, with copy-paste snippets.
```

**Commit:** `feat(embed): add web component and iframe viewer`

### [ ] 7.3 Images that carry their source

**Done when:** export → drop into studio → identical document.

```text
Embed the diagram source in exported SVGs (a <metadata> element with the YAML, base64-encoded) and PNGs (an iTXt chunk). Use the extension .diagram.svg / .diagram.png. In the studio, accept drag-and-drop or paste of these images and restore the document. Add round-trip tests.
```

**Commit:** `feat(export): embed diagram source in SVG and PNG`

### [ ] 7.4 CI rendering and visual diffs

**Done when:** a PR that edits a diagram gets a comment with both versions.

```text
Create a composite GitHub Action (action.yml at repo root) that finds *.diagram.yaml files, validates them, renders SVGs to a configurable folder, and on pull requests renders the base and head versions of changed diagrams and posts a comment with side-by-side images. Add a usage example for other repos.
```

**Commit:** `ci: add action to render diagrams and post visual diffs`

### [ ] 7.5 Hosted viewer and gallery

**Done when:** the site deploys on each push to main, and `/?src=<raw GitHub URL>` works.

```text
Create apps/site: a static site (Vite) that hosts the read-only viewer at /view?src=<url>, the /embed route, a gallery of examples/ with thumbnails, and the docs from docs/. Deploy to GitHub Pages or Cloudflare Pages via a workflow. Only fetch src from https URLs; show a clear error for invalid files.
```

**Commit:** `feat(site): publish hosted viewer and example gallery`

## Phase 8 — Beyond v1.0

Pick these in any order once v1.0 works.

### [ ] 8.1 MCP App: live diagrams inside Claude

**Done when:** in Claude Desktop, `show_diagram` shows a live, pannable diagram in the conversation.

```text
Add MCP Apps support to packages/mcp-server using @modelcontextprotocol/ext-apps: register a ui:// resource that bundles the embed viewer as a single HTML file, link it from a show_diagram tool, and wire the app bridge so clicking an element in the view sends a tool call back (e.g. 'explain this element'). Follow the official ext-apps examples and test in Claude Desktop.
```

**Commit:** `feat(mcp): render diagrams inline as an MCP App`

### [ ] 8.2 Remote MCP server

**Done when:** it deploys to a serverless host and connects as a custom connector.

```text
Add a Streamable HTTP transport to packages/mcp-server, following the latest MCP spec (stateless requests). Store diagrams in a configurable backend (a GitHub repo via the API first). Add OAuth as the spec describes, and deploy instructions for Cloudflare Workers.
```

**Commit:** `feat(mcp): add remote Streamable HTTP transport`

### [ ] 8.3 Code-to-diagram importers

**Done when:** `dstudio import` produces dependency, class and ER diagrams for this repo.

```text
Add `dstudio import deps|classes|db <path>`: deps uses package.json workspaces and import statements to build a dependency/component diagram; classes uses the TypeScript compiler API for classes, interfaces and relations; db reads a Prisma schema or SQL DDL into an ER diagram. Output normal .diagram.yaml files, keeping manual pins and steps when re-importing.
```

**Commit:** `feat(import): generate diagrams from source code`

### [ ] 8.4 Interop: PlantUML and draw.io

**Done when:** PlantUML class and sequence diagrams import, and a diagram exports to a .drawio file that opens in draw.io.

```text
Add `dstudio import plantuml <file>` for class and sequence diagrams, and `dstudio export <file> --format drawio` writing draw.io XML with one cell per element and edge. Reuse the id-from-label rules from the Mermaid importer (5.7). Test with small fixtures and report unsupported syntax as issues.
```

**Commit:** `feat(interop): add PlantUML import and draw.io export`

### [ ] 8.5 Real-time collaboration (optional)

**Done when:** two browser windows edit the same diagram without conflicts.

```text
Add optional real-time collaboration to apps/studio with Yjs: map core operations onto a Yjs document, sync over a y-websocket server started by `dstudio studio --collab`, and show other people's cursors and selections. Saving still writes the deterministic .diagram.yaml file.
```

**Commit:** `feat(studio): add real-time collaboration with Yjs`
