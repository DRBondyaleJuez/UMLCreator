# The diagram file format (version 1)

Each diagram is one `*.diagram.yaml` file. It is the single source of truth: the studio, the CLI,
the MCP server and every export read and write this file. The format is defined in Zod in
[packages/core/src/schema.ts](../packages/core/src/schema.ts); the JSON Schema generated from it is
[packages/core/schema/v1.json](../packages/core/schema/v1.json) (`pnpm schema` regenerates it).

Full examples: [examples/class-tienda-pedidos.diagram.yaml](../examples/class-tienda-pedidos.diagram.yaml)
and [examples/flowchart-devolucion.diagram.yaml](../examples/flowchart-devolucion.diagram.yaml).

## A small example

```yaml
# Optional comment block. It is kept when the file is saved.

$schema: ../packages/core/schema/v1.json
version: 1
id: tienda-mini
type: class
title: Tienda online – mínimo

elements:
  - id: pedido
    kind: class
    name: Pedido
    attributes: ['+total: Double']
  - id: item-pedido
    kind: class
    name: ItemPedido

relations:
  - id: pedido-contiene-items
    kind: composition
    from: pedido
    to: item-pedido
    label: contiene
    multiplicity: { from: '1', to: '1..*' }
```

## Top-level fields

Written in this order.

| Field         | Required | Type           | Meaning                                                                                                                              |
| ------------- | -------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `$schema`     | no       | string         | Path or URL of the JSON Schema, so editors validate and autocomplete. In other repos: `./node_modules/@diagram/core/schema/v1.json`. |
| `version`     | yes      | `1`            | Format version. Files from a newer format are refused rather than misread.                                                           |
| `id`          | yes      | id             | The diagram's own id.                                                                                                                |
| `type`        | yes      | a diagram type | Which element and relation kinds are allowed: `flowchart`, `class`, or one listed under [Other diagram types](#other-diagram-types). |
| `title`       | yes      | text           | Shown above the diagram.                                                                                                             |
| `description` | no       | text           | One or two sentences on what the diagram explains.                                                                                   |
| `elements`    | yes      | list           | The boxes. May be empty (`[]`).                                                                                                      |
| `relations`   | yes      | list           | The lines between boxes. May be empty (`[]`).                                                                                        |
| `style`       | no       | map            | Presentation settings (below).                                                                                                       |
| `layout`      | no       | map            | Layout settings and hand-placed positions (below).                                                                                   |
| `steps`       | no       | list           | An optional storyboard for presenting the diagram step by step (below).                                                              |

**Ids** are lowercase ASCII words joined by single hyphens: `item-pedido`, `f12`, `cliente`. They
are stable: relations, steps and pins refer to them, so renaming a label never breaks a link. Ids
must be unique across both elements and relations. To turn a label into an id, drop accents and
replace spaces with hyphens (`Añadir al carrito` → `anadir-al-carrito`).

## Elements

Common fields, in written order: `id` (required), `kind` (required), `name` (required, the visible
label), `parent` (optional: the id of the container it sits in, in types that have containers),
`description` (optional, longer explanation).

### Flowchart element kinds

| `kind`     | Shape         | Use for                                          |
| ---------- | ------------- | ------------------------------------------------ |
| `start`    | rounded pill  | where the process begins                         |
| `end`      | rounded pill  | where it finishes                                |
| `process`  | rectangle     | an action ("Verificar estado producto")          |
| `decision` | diamond       | a question with branches ("¿Dentro de 30 días?") |
| `io`       | parallelogram | input or output (a form, a report)               |

### Class diagram element kinds and fields

`kind` is one of `class`, `abstract`, `interface`, `enum`. Extra fields:

| Field        | Type         | Meaning                                                                |
| ------------ | ------------ | ---------------------------------------------------------------------- |
| `stereotype` | text         | Shown as «stereotype» above the name, e.g. `aggregate`.                |
| `attributes` | list of text | Free UML text, one per line: `"+nombre: String"`. Enum values go here. |
| `methods`    | list of text | Free UML text: `"+calcularTotal(): Double"`.                           |

## Relations

Fields, in written order: `id`, `kind`, `from`, `to` (element ids; all four required), then
optional `label`, `multiplicity` (class diagrams only), `animate` and `description`.

`animate` makes a relation move in every view, the studio and exported SVGs alike (plain CSS, so
it plays on GitHub too; people who ask their system for reduced motion see it still):

```yaml
- id: pedido-a-pago
  kind: flow
  from: pedido
  to: pago
  animate: { flow: forward, speed: fast, pulse: true }
```

| Field   | Values                   | Meaning                                                  |
| ------- | ------------------------ | -------------------------------------------------------- |
| `flow`  | `forward`, `backward`    | Dashes move along the line, from `from` to `to` or back. |
| `speed` | `slow`, `normal`, `fast` | How fast the dashes move (default `normal`).             |
| `pulse` | `true`                   | The line gently swells and settles, to draw the eye.     |

### Flowchart relation kinds

Only `flow`. Label the branches that leave a decision (`Sí`, `No`). A flow may not enter a `start`
or leave an `end`.

### Class diagram relation kinds

| `kind`        | Drawn as                     | Meaning                                               | Allowed between                                                  |
| ------------- | ---------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------- |
| `association` | solid line, open arrow       | one uses or knows the other                           | any                                                              |
| `aggregation` | solid line, hollow diamond   | a whole that groups parts which can exist alone       | any                                                              |
| `composition` | solid line, filled diamond   | a whole that owns its parts (`Pedido` → `ItemPedido`) | any                                                              |
| `inheritance` | solid line, hollow triangle  | `from` is a kind of `to`                              | class/abstract → class/abstract, interface → interface; no enums |
| `realization` | dashed line, hollow triangle | `from` implements the interface `to`                  | class/abstract/enum → interface                                  |
| `dependency`  | dashed line, open arrow      | `from` depends on `to` briefly                        | any                                                              |

`multiplicity` has optional `from` and `to`, each like `1`, `*`, `0..1`, `1..*` or `2..5`, always
quoted in the file: `multiplicity: {from: "1", to: "0..*"}`.

## Other diagram types

These types use the same element and relation fields. **Containers** (marked below) hold other
elements: an element sits inside one when its `parent` is the container's id. The layout draws the
container around everything inside it, nested as deep as needed.

### `usecase`: who uses the system and for what

| Element kind | Drawn as                 | Notes                                                    |
| ------------ | ------------------------ | -------------------------------------------------------- |
| `actor`      | stick figure, name below | a person or system using this one; never inside `system` |
| `usecase`    | ellipse                  | something an actor can do ("Realizar pago")              |
| `system`     | frame, title top-left    | **container**: the system boundary                       |

| Relation kind    | Drawn as                        | Allowed between                    |
| ---------------- | ------------------------------- | ---------------------------------- |
| `association`    | plain line                      | an actor and a use case            |
| `include`        | dashed arrow labelled «include» | use case → use case                |
| `extend`         | dashed arrow labelled «extend»  | use case → use case                |
| `generalization` | hollow triangle                 | actor → actor, use case → use case |

### `component`: the parts of a system and their dependencies

| Element kind | Drawn as                        | Notes                                      |
| ------------ | ------------------------------- | ------------------------------------------ |
| `component`  | box with the UML component icon | a service, app or library                  |
| `database`   | cylinder                        | a database or cache                        |
| `external`   | dashed box, «external»          | a system you don't own (a bank API)        |
| `queue`      | cylinder on its side            | a message queue or topic                   |
| `group`      | frame, title top-left           | **container**: a layer or area ("Backend") |

Elements and relations may have a `technology` ("PostgreSQL", "HTTPS/JSON"), shown under the name.
Relations: `dependency` (dashed arrow) and `connector` (solid arrow, e.g. a call). Lines connect
elements, not groups; they may cross group borders.

### `sequence`: messages between participants over time

Elements are participants, drawn as columns in the order of the file: `participant` (box), `actor`
(stick figure) or `database` (cylinder). Relations are messages, drawn as rows top to bottom in the
order of the file: `sync` (a call: solid arrow; the receiver is busy until it replies), `async`
(open arrow, nobody waits) and `reply` (dashed arrow). A message may go from a participant to
itself (a loop). Change the order with `moveRelation` and `moveElement`, or by dragging in the
studio.

Sequence diagrams also have `fragments`, boxes around consecutive messages:

```yaml
fragments:
  - id: resultado-pago
    kind: alt # alt, opt, loop, par, break or critical
    label: '[tarjeta autorizada]' # the guard of the first section
    from: pago-aprobado # first message inside
    to: mostrar-error # last message inside
    else:
      - { at: pago-rechazado, label: '[fondos insuficientes]' } # a new section starts here
```

Fragments may be nested, but two fragments may not overlap partly. Removing a message removes the
fragments that refer to it.

### `activity`: a workflow, optionally in swimlanes

| Element kind        | Drawn as           | Notes                                                  |
| ------------------- | ------------------ | ------------------------------------------------------ |
| `initial`           | filled dot         | where the workflow starts                              |
| `final`             | bullseye           | where it ends                                          |
| `action`            | rounded box        | something someone does                                 |
| `decision`, `merge` | small diamond      | branches split (label the flows: `[Sí]`) and come back |
| `fork`, `join`      | thick bar          | work splits into parallel branches, and waits for all  |
| `lane`              | full-height column | **container**: a swimlane, one per role ("Cliente")    |

Relations: `flow`, with an optional guard as `label`. Nothing flows into `initial` or out of
`final`. With lanes, the flow runs top to bottom and each node sits in its lane's column; lanes
appear left to right in the order of the file. Without lanes it is laid out like a flowchart.

### `state`: a state machine

| Element kind | Drawn as      | Notes                                              |
| ------------ | ------------- | -------------------------------------------------- |
| `initial`    | filled dot    | the starting point (also inside a composite state) |
| `final`      | bullseye      | the end                                            |
| `state`      | rounded box   | a situation it can be in ("Pagado")                |
| `composite`  | frame         | **container**: a state made of sub-states          |
| `choice`     | small diamond | the next state depends on a condition              |

Relations: `transition`, labelled with the event (`pago aprobado`, `cancelar / reembolsar`).
Transitions may start or end at a composite state.

### `package`: how code is organised

`package` (folder; **container**, and packages may contain packages), `class` and `interface`
(boxes with just a name). Relations: `dependency` (dashed arrow) and `import` (dashed arrow
labelled «import»). Lines may start or end at packages.

### `deployment`: where software runs

| Element kind  | Drawn as                  | Notes                                                        |
| ------------- | ------------------------- | ------------------------------------------------------------ |
| `node`        | 3D box                    | **container**: a server, VM, cluster or pod                  |
| `device`      | 3D box, «device»          | **container**: a phone, laptop, sensor                       |
| `environment` | dashed frame              | **container**: a runtime inside a node (JVM, Node.js, nginx) |
| `artifact`    | page with a folded corner | something deployed: a file, package, image                   |
| `database`    | cylinder                  |                                                              |

Elements may have a `stereotype` and a `technology`. Relations: `communication` (plain line, put
the protocol in `technology`: `HTTPS`) and `dependency`. Lines may connect nodes.

### `object`: a snapshot of concrete objects

`object` boxes with an underlined name (`pedido1042 : Pedido`) and slot values in `attributes`
(`total = 59.90`). Relations: `link` (plain line, optional label).

### `er`: database tables

`entity` boxes are tables: `name` is the table, `attributes` its columns, one per line
(`id PK`, `cliente_id FK`, `email UNIQUE`). Relations are `relationship` lines with an optional
verb as `label` and crow's-foot ends from `cardinality`:

```yaml
- id: cliente-hace-pedidos
  kind: relationship
  from: clientes
  to: pedidos
  label: hace
  cardinality: { from: one, to: zero-or-many } # one, zero-or-one, one-or-many, zero-or-many
```

### `c4`: architecture at three zoom levels

One file holds the whole model; each view shows one level.

| Element kind      | Level and where it goes                                                 |
| ----------------- | ----------------------------------------------------------------------- |
| `person`          | top level: who uses the systems                                         |
| `system`          | top level: a software system (**container** of containers)              |
| `external-system` | top level: a system you don't own                                       |
| `container`       | inside a `system`: an app, service or API (**container** of components) |
| `database`        | inside a `system` (or a `container`)                                    |
| `component`       | inside a `container`                                                    |

Give elements a `description` (shown in the box) and a `technology` (`[Container: React]`).
Relations: `uses`, with a `label` ("llama a") and a `technology` ("JSON/HTTPS"). Draw relations
between the most precise elements you know (component to component); each view moves them up to
the boxes it shows. Render a level with `dstudio render <file> --view <system or container id>`;
without `--view` you get the top level. In the studio, double-click a system or container to zoom
in, and use the breadcrumb to go back out.

### `timeline`: a plan over time (Gantt)

| Element kind | Drawn as                    | Fields                                                                |
| ------------ | --------------------------- | --------------------------------------------------------------------- |
| `task`       | a bar from `start` to `end` | `start`, `end` (dates like `2027-01-11`), optional `progress` (0–100) |
| `milestone`  | a diamond on its date       | `start`                                                               |
| `section`    | a band with its tasks       | **container**; no dates                                               |

Relations: `dependency`, an arrow from the end of one item to the start of the next. The calendar
is drawn to scale (weeks for short plans, months for long ones), with task names in a column on
the left. Rows follow the order of the file.

### `mindmap`: ideas around one centre

One `root` and any number of `topic`s; each topic's `parent` is the root or another topic, which
makes the tree. The root's topics are split left and right; deeper topics go further out.
Relations: `link`, an optional dashed cross-link between any two topics.

## Mermaid

[Mermaid](https://mermaid.js.org) is the text diagram language GitHub renders in Markdown. Import
turns Mermaid into normal `*.diagram.yaml` files; export goes the other way.

```sh
pnpm dstudio import mermaid docs/reference/uml-examples.md --out docs/diagrams   # every block, named after its heading
pnpm dstudio import mermaid flujo.mmd --type component                           # one diagram, next to the input
pnpm dstudio export examples/sequence-checkout.diagram.yaml --format mermaid     # prints Mermaid text
```

| Mermaid               | Becomes                                                                                                                                                                                                                                                                                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `flowchart` / `graph` | `flowchart` without subgraphs; `decision` for `{...}`, `io` for `[/.../]`, `start`/`end` for rounded nodes with no arrow in/out. With subgraphs: `usecase` when rounded `([...])` nodes sit outside them (actors), otherwise `component` (`[(...)]` is a database, a subgraph named "Extern..." holds external systems). `--type` overrides the guess. |
| `classDiagram`        | `class`: members, `<<interface>>`/`<<abstract>>`/`<<enumeration>>`, relations with multiplicities and labels. `+String id` becomes `+id: String`.                                                                                                                                                                                                      |
| `sequenceDiagram`     | `sequence`: `participant`/`actor` (`as` gives the name), `->>` call, `-->>` reply, `-)` async, and `alt`/`opt`/`loop`/`par`/`break`/`critical` fragments with `else` sections.                                                                                                                                                                         |

Ids come from labels: "Añadir al carrito" becomes `anadir-al-carrito`, `ItemPedido` becomes
`item-pedido`, and a repeat gets `-2`. Anything not understood (notes, styling, other diagram
kinds) is reported as an `unsupported-syntax` issue with its line, never dropped silently. A
diagram kind that can't be imported at all is an error, and no file is written.

Export writes `class` and `sequence` diagrams in their own Mermaid syntax, and `flowchart`,
`usecase`, `component`, `package`, `deployment`, `activity` and `state` as a flowchart, with
containers as subgraphs. Other types are refused with an issue; export them as SVG or PNG.

## PlantUML and draw.io

`dstudio import plantuml` reads the common subset of [PlantUML](https://plantuml.com) class and
sequence diagrams (`@startuml` ... `@enduml`, one diagram per file) into a normal
`*.diagram.yaml`. It uses the same id rules as Mermaid import and reports anything it skips as an
`unsupported-syntax` issue with its line.

```sh
pnpm dstudio import plantuml tienda.puml                      # writes tienda.diagram.yaml next to it
pnpm dstudio export tienda.diagram.yaml --format drawio       # writes tienda.drawio
```

| PlantUML | Becomes                                                                                                                                                                                                                                                                  |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| class    | `class`: `class`/`abstract class`/`interface`/`enum` (with `as` aliases), members in a block or as `Name : member`, relations `<\|--` `--\|>` `<\|..` `..\|>` `*--` `o--` `-->` `..>` `--` `..` (direction hints like `-down->` ignored) with multiplicities and labels. |
| sequence | `sequence`: `participant`/`actor`/`database` (`as` gives the name), `->` call, `->>` async, `-->` reply (and the reversed `<-` forms), `return`, `alt`/`opt`/`loop`/`par`/`break`/`critical` fragments with `else` and `end`. `activate`/`deactivate` are derived.       |

Skipped with a warning: notes, `skinparam`/`hide`/`legend`, packages, `group`, separators, and
arrows such as `#--` or `->x`. A file that is neither a class nor a sequence diagram is an error and
nothing is written.

The draw.io export writes uncompressed mxGraph XML that draw.io (diagrams.net) opens: one vertex cell
per element (value = its name, positioned by the same layout as the SVG) and one edge cell per
relation (value = its label, with source and target). Cell ids are `el-<id>` and `rel-<id>`. Members
of class boxes and sequence lifelines are not drawn; the output has no timestamps and is identical
for identical input.

## Style

| Field    | Type    | Meaning                                                      |
| -------- | ------- | ------------------------------------------------------------ |
| `theme`  | text    | `light` or `dark`. `default` and unknown names mean `light`. |
| `legend` | boolean | Show a legend of the kinds used. Off when unset.             |

## Layout

| Field       | Type                          | Meaning                                                                                                                                       |
| ----------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `engine`    | `elk-layered`                 | The auto-layout algorithm.                                                                                                                    |
| `direction` | `down`, `right`, `up`, `left` | Main direction of the flow.                                                                                                                   |
| `pinned`    | map of id → `{x, y}`          | Only boxes a person moved by hand, as the top-left corner of the box. Auto-layout places everything else, so moving one box changes one line. |

## Steps

Each step is one frame of a presentation, applied in order:

| Field           | Type                         | Meaning                                                                                                |
| --------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------ |
| `show`          | list of ids                  | Elements or relations that appear in this step.                                                        |
| `hide`          | list of ids                  | Ones that disappear.                                                                                   |
| `highlight`     | list of ids                  | Ones emphasised in this step; others dim.                                                              |
| `highlightPath` | `{ from, to }` (element ids) | The shortest chain of relations between two elements: highlighted, and flowing from `from` to `to`.    |
| `flow`          | list of relation ids         | Relations whose dashes move during this step (direction and speed from their `animate`, else forward). |
| `pulse`         | list of ids                  | Elements or relations that pulse during this step.                                                     |
| `note`          | text                         | Caption shown with the step.                                                                           |

How a step is played (the studio, presentation mode and animated exports all follow these rules):

- An item listed in some step's `show` stays hidden until that step. Items no step shows are
  context: visible from the first step.
- `hide` removes an item from that step on; a later `show` brings it back.
- An element inside a hidden container is hidden too, and a relation appears as soon as both of its
  ends are visible, so steps rarely need to list relations.
- `highlight` lasts one step. While it is set, every other visible item is dimmed. A highlighted
  relation keeps its two ends lit.
- `highlightPath`, `flow` and `pulse` also last one step. A path follows the relations in either
  direction, preferring the arrows, and lights up only what the step shows.

`dstudio render <file> --step 2` draws one step as it looks when presented. In the studio, select
two elements and press **T** (or **Trace path** in the inspector) to light up the path between them
without changing the file; **Add as step** keeps it as a `highlightPath` step.

Press **P** (or **Present**) to show the steps full screen: arrow keys, Space or a click move on,
**L** turns on a laser pointer and **Esc** ends. To share the story as a picture that plays by
itself, run `dstudio export <file> --format animated-svg --interval 2000` (or **Export → Animated
SVG** in the studio). It writes `<name>.animated.svg`: each step is a frame shown for `interval` ms,
with its `note` as a caption, looping. It uses CSS only, no script, so GitHub and browsers play it
in an `<img>`; viewers without animation, and readers who ask for reduced motion, see the whole
diagram instead.

`dstudio export <file> --format html` (or **Export → Interactive HTML**) writes `<name>.html`, one
file that opens from disk with no server or network: pan and zoom, **Fit**, the step player (← →),
a light/dark switch, tooltips with each item's `description`, and **Download source**, which gives
back the `.diagram.yaml` file unchanged.

## Images that carry their source

An exported image can hold the file it was drawn from, so it can be edited again later:
`dstudio render <file> --embed-source` writes `<name>.diagram.svg` (or `.diagram.png` with
`--format png`), and an output named `*.diagram.svg` / `*.diagram.png` always gets the source.
The studio's **Export → SVG image** does the same. Drop such an image on the studio, or paste it
(a copied file, or the SVG's text), and the diagram opens as a new unsaved file, identical to the
one exported.

- SVG: a `<metadata id="ds-source" data-encoding="base64">` element right after `<svg>`, holding
  the file's UTF-8 text in base64.
- PNG: an `iTXt` chunk (PNG's text chunk) with the keyword `diagram-studio-source` and the file's
  UTF-8 text, uncompressed.

Copying an image from a web page ("Copy image") re-encodes it and drops the source; download the
file instead. Anyone with the image can read the source, so don't embed anything secret.

## How files are written

`writeDiagram` always produces the same bytes for the same document, so saving an unchanged diagram
never shows up in git:

- Keys in the fixed order listed in this page; pinned positions sorted by id.
- 2-space indentation, UTF-8, LF line endings, one trailing newline, no line folding.
- A blank line before `elements`, `relations`, `style`, `layout` and `steps`.
- Short lists and small maps on one line: `attributes`, `methods`, `multiplicity`, pinned points and
  step lists.
- Empty optional sections are left out (`style: {}`, `steps: []`, `attributes: []`, `pinned: {}`).
- Values that old YAML 1.1 tools read as booleans (`No`, `yes`, `on`, ...) are quoted.
- Only the comment block at the top of the file is kept. Comments elsewhere are dropped when the
  studio, CLI or an agent saves the file, so put notes in `description` fields instead.

## Editor support

In this repo, VS Code with the [YAML extension](https://marketplace.visualstudio.com/items?itemName=redhat.vscode-yaml)
validates and autocompletes `*.diagram.yaml` files through `.vscode/settings.json`. In other
editors, or as an alternative, a first-line comment also works:
`# yaml-language-server: $schema=../packages/core/schema/v1.json`.

## Changing a diagram from code

Programs never edit the YAML text. They call `applyOps(doc, ops)` from `@diagram/core` with JSON
operations such as:

```json
[
  { "op": "addElement", "element": { "id": "pago", "kind": "class", "name": "Pago" } },
  {
    "op": "addRelation",
    "relation": { "id": "pedido-genera-pago", "kind": "dependency", "from": "pedido", "to": "pago" }
  },
  { "op": "pin", "id": "pago", "x": 480, "y": 120 }
]
```

Available operations: `addElement`, `updateElement`, `removeElement`, `renameElement`,
`addRelation`, `updateRelation`, `removeRelation`, `pin`, `unpin`, `setStyle`, `setLayout`,
`setMeta`, `addStep`, `updateStep`, `removeStep`, `moveStep` (`{ "op": "moveStep", "index": 2, "to": 0 }` reorders the storyboard), `moveElement` and `moveRelation` (change the order: participant columns and message rows in sequence diagrams), `addFragment`, `updateFragment`, `removeFragment` (sequence diagrams), and `replaceDocument` (the whole document at once, used when the file text is edited). In `changes`, `null` removes a field. A batch is
all-or-nothing, and the result includes the inverse operations for undo.
