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

| Field         | Required | Type                 | Meaning                                                                                                                              |
| ------------- | -------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `$schema`     | no       | string               | Path or URL of the JSON Schema, so editors validate and autocomplete. In other repos: `./node_modules/@diagram/core/schema/v1.json`. |
| `version`     | yes      | `1`                  | Format version. Files from a newer format are refused rather than misread.                                                           |
| `id`          | yes      | id                   | The diagram's own id.                                                                                                                |
| `type`        | yes      | `flowchart`, `class` | Which element and relation kinds are allowed. More types arrive in phase 5.                                                          |
| `title`       | yes      | text                 | Shown above the diagram.                                                                                                             |
| `description` | no       | text                 | One or two sentences on what the diagram explains.                                                                                   |
| `elements`    | yes      | list                 | The boxes. May be empty (`[]`).                                                                                                      |
| `relations`   | yes      | list                 | The lines between boxes. May be empty (`[]`).                                                                                        |
| `style`       | no       | map                  | Presentation settings (below).                                                                                                       |
| `layout`      | no       | map                  | Layout settings and hand-placed positions (below).                                                                                   |
| `steps`       | no       | list                 | An optional storyboard for presenting the diagram step by step (below).                                                              |

**Ids** are lowercase ASCII words joined by single hyphens: `item-pedido`, `f12`, `cliente`. They
are stable: relations, steps and pins refer to them, so renaming a label never breaks a link. Ids
must be unique across both elements and relations. To turn a label into an id, drop accents and
replace spaces with hyphens (`Añadir al carrito` → `anadir-al-carrito`).

## Elements

Common fields, in written order: `id` (required), `kind` (required), `name` (required, the visible
label), `description` (optional, longer explanation).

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
optional `label`, `multiplicity` (class diagrams only) and `description`.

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

| Field       | Type        | Meaning                                         |
| ----------- | ----------- | ----------------------------------------------- |
| `show`      | list of ids | Elements or relations that appear in this step. |
| `hide`      | list of ids | Ones that disappear.                            |
| `highlight` | list of ids | Ones emphasised in this step; others dim.       |
| `note`      | text        | Caption shown with the step.                    |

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
`setMeta`, `addStep`, `updateStep`, `removeStep`, and `replaceDocument` (the whole document at once, used when the file text is edited). In `changes`, `null` removes a field. A batch is
all-or-nothing, and the result includes the inverse operations for undo.
