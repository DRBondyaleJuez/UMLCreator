---
name: diagram-studio
description: Create, edit and render diagrams (flowcharts, UML class diagrams) stored as *.diagram.yaml files, using the dstudio CLI. Use when the user asks to diagram, draw, sketch or visualise a process, a data model, a codebase's structure or classes, or to change, check or export an existing .diagram.yaml file.
---

# Diagram Studio

Diagrams are text files (`*.diagram.yaml`) that live in the repo. You never write the YAML by hand:
you create a file with `dstudio new`, change it with small JSON **operations** through
`dstudio ops`, and look at the result with `dstudio render`. People open the same files in the
Diagram Studio editor.

## Pick the diagram type

| The user wants to explain…                                         | Type        |
| ------------------------------------------------------------------ | ----------- |
| a process, an algorithm, a request's path, a decision ("what if…") | `flowchart` |
| a data model, classes and their fields, how domain objects relate  | `class`     |

Run `dstudio types --json` for the element and relation kinds of each type. If none fits (sequence,
component, deployment…), say so and use the closest type rather than forcing a bad fit.

## The commands

All commands accept `--json`; use it, and read the output.

| Command                                                     | Does                                                        |
| ----------------------------------------------------------- | ----------------------------------------------------------- |
| `dstudio types --json`                                      | types, element kinds, relation kinds                        |
| `dstudio schema <type>`                                     | JSON Schema of one type: every field                        |
| `dstudio new <file> --type <type> --title "<title>" --json` | creates an empty diagram                                    |
| `dstudio ops <file> --ops '<json array>' --json`            | applies operations, all or nothing; prints issues           |
| `dstudio ops <file> --ops @ops.json --json`                 | same, operations read from a file (best for big batches)    |
| `dstudio describe <file> --json`                            | ids, kinds, names, relations and problems                   |
| `dstudio validate <file> --json`                            | problems only; exit code 1 when there are errors            |
| `dstudio render <file> --format png --out <png>`            | draws the diagram so you can look at it                     |
| `dstudio import mermaid <file> --json`                      | Mermaid (.mmd or .md) to .diagram.yaml; lists skipped lines |
| `dstudio import deps <root> --out <file> --json`            | workspace packages and dependencies as a package diagram    |
| `dstudio import classes <path> --out <file> --json`         | TypeScript classes/interfaces/enums as a class diagram      |
| `dstudio import db <file.prisma> --out <file>`              | Prisma schema or SQL DDL (.sql) as an ER diagram            |
| `dstudio export <file> --format mermaid`                    | prints the diagram as Mermaid (for Markdown on GitHub)      |
| `dstudio import plantuml <file> --json`                     | PlantUML class or sequence (.puml); lists skipped lines     |
| `dstudio export <file> --format drawio --json`              | writes `<name>.drawio`: draw.io XML, one cell per item      |
| `dstudio export <file> --format animated-svg --json`        | writes `<name>.animated.svg`, the steps playing in a loop   |
| `dstudio export <file> --format html --json`                | writes `<name>.html`: zoom, steps, tooltips; works offline  |
| `dstudio render <file> --embed-source --json`               | writes `<name>.diagram.svg`, an image that carries the file |

The three code importers update `--out` in place when it exists: pins, steps and descriptions are kept
for elements that are still in the code; elements that are gone are removed. `classes` shows exported
declarations only and at most 40 boxes (`--all`, `--types`, `--max <n>`, `--members <n>`).

The file format is documented in `docs/format.md` of the Diagram Studio repo.

## Operations

```json
[
  {
    "op": "addElement",
    "element": {
      "id": "pedido",
      "kind": "class",
      "name": "Pedido",
      "attributes": ["+total: Double"],
      "methods": ["+calcularTotal(): Double"]
    }
  },
  {
    "op": "addRelation",
    "relation": {
      "id": "pedido-contiene-items",
      "kind": "composition",
      "from": "pedido",
      "to": "item-pedido",
      "label": "contiene",
      "multiplicity": { "from": "1", "to": "1..*" }
    }
  },
  {
    "op": "updateElement",
    "id": "pedido",
    "changes": { "description": "Una compra", "stereotype": null }
  },
  { "op": "renameElement", "id": "pedido", "newId": "orden" },
  { "op": "removeElement", "id": "pago" },
  { "op": "setMeta", "changes": { "title": "Tienda – pedidos" } },
  { "op": "setLayout", "changes": { "direction": "right" } },
  { "op": "addStep", "step": { "show": ["pedido"], "note": "Todo empieza con un pedido." } }
]
```

Also: `updateRelation`, `removeRelation`, `pin`/`unpin` (hand placement; leave layout to the
engine), `setStyle` (`legend: true`), `updateStep`, `removeStep`, `moveStep` (`index` → `to`). In `changes`, `null` removes a
field. A batch is all or nothing: if one operation fails, nothing changes and the output says why
and how to fix it (e.g. "targets 'prodcto', which doesn't exist. Did you mean 'producto'?").
Removing an element also removes its relations, step references and pin.

## Ids and names

- **Ids** are lowercase ASCII words joined by hyphens: `item-pedido`, `api-gateway`, `f3`. Derive
  them from the name: drop accents, spaces become hyphens (`Añadir al carrito` → `anadir-al-carrito`).
- Ids are stable: relations, steps and pins refer to them. Change a **name** freely; rename an id
  only with `renameElement`, which updates every reference.
- Relation ids say what they connect: `cliente-realiza-pedido`, or `f1`, `f2`… for flowcharts.
- **Names** are what readers see. Write them in the language of the codebase or conversation
  (Spanish stays Spanish: `¿Dentro de 30 días?`). Class names in the code's case (`ItemPedido`).

## The loop

1. `describe` the file (or `new` it) so you know the ids that exist.
2. Plan the whole change, then send it as **one** `ops` batch (a few dozen operations is fine).
3. Read the result: `ok`, `issues` (errors block, warnings don't).
4. `render --format png` and **look at the image**. Check: is anything unreadable, crossing
   badly, missing, mislabelled? Does it answer the user's question?
5. Fix with another small batch, render again. Stop when the picture explains the thing well.
6. Tell the user the file path and what the diagram shows; mention any warnings left.

## Quality rules

- **At most ~25 elements per diagram.** A big system becomes several diagrams (views): one per
  subsystem or question, each with its own file and title.
- **Every element earns its place.** Leave out getters, setters, utility classes and trivial steps.
- **Labels mean something:** `Validar pago`, not `Paso 3`; relation labels are verbs (`contiene`,
  `realiza`). Every branch leaving a decision is labelled (`Sí` / `No`).
- **Flowcharts:** exactly one `start`; every path reaches an `end`; decisions are questions.
- **Class diagrams:** use the specific relation: `composition` (the part can't exist alone),
  `aggregation` (it can), `inheritance` (is a), `realization` (implements an interface),
  `dependency` (uses briefly), `association` (knows). Add multiplicities on associations.
- **Tell a story with steps** when the user will present the diagram: 3–6 steps, each showing a
  few new items with a one-sentence `note`. To follow a request or a data flow, use a step with
  `highlightPath: { from: a, to: b }`; `flow` and `pulse` animate lines and boxes for one step,
  and a relation's `animate: { flow: forward }` animates it always. Check a step with
  `dstudio render <file> --step 2`, and share the whole story with
  `dstudio export <file> --format animated-svg`.
- Turn the legend on (`setStyle` `{ "legend": true }`) when readers may not know UML.

## Worked example 1: the order model of an online shop

User: "Draw the order model: customers place orders, orders have line items, each item is a
product."

```sh
dstudio new docs/diagrams/pedidos.diagram.yaml --type class --title "Tienda – pedidos" --json
dstudio ops docs/diagrams/pedidos.diagram.yaml --json --ops @ops.json
```

`ops.json`:

```json
[
  {
    "op": "addElement",
    "element": {
      "id": "cliente",
      "kind": "class",
      "name": "Cliente",
      "attributes": ["+nombre: String", "+email: String"]
    }
  },
  {
    "op": "addElement",
    "element": {
      "id": "pedido",
      "kind": "class",
      "name": "Pedido",
      "attributes": ["+fecha: Date", "+total: Double"],
      "methods": ["+calcularTotal()"]
    }
  },
  {
    "op": "addElement",
    "element": {
      "id": "item-pedido",
      "kind": "class",
      "name": "ItemPedido",
      "attributes": ["+cantidad: Integer"]
    }
  },
  {
    "op": "addElement",
    "element": {
      "id": "producto",
      "kind": "class",
      "name": "Producto",
      "attributes": ["+nombre: String", "+precio: Double"]
    }
  },
  {
    "op": "addRelation",
    "relation": {
      "id": "cliente-realiza-pedido",
      "kind": "association",
      "from": "cliente",
      "to": "pedido",
      "label": "realiza",
      "multiplicity": { "from": "1", "to": "0..*" }
    }
  },
  {
    "op": "addRelation",
    "relation": {
      "id": "pedido-contiene-items",
      "kind": "composition",
      "from": "pedido",
      "to": "item-pedido",
      "label": "contiene",
      "multiplicity": { "from": "1", "to": "1..*" }
    }
  },
  {
    "op": "addRelation",
    "relation": {
      "id": "item-incluye-producto",
      "kind": "association",
      "from": "item-pedido",
      "to": "producto",
      "label": "incluye",
      "multiplicity": { "from": "*", "to": "1" }
    }
  },
  { "op": "setStyle", "changes": { "legend": true } }
]
```

Then `dstudio render docs/diagrams/pedidos.diagram.yaml --format png --out pedidos.png`, look at
`pedidos.png`, and report.

## Worked example 2: a returns process, then a fix

User: "Diagram how a return is approved: within 30 days and product OK → refund, else reject."

```json
[
  {
    "op": "addElement",
    "element": { "id": "solicitar", "kind": "start", "name": "Solicitar devolución" }
  },
  {
    "op": "addElement",
    "element": { "id": "dentro-plazo", "kind": "decision", "name": "¿Dentro de 30 días?" }
  },
  {
    "op": "addElement",
    "element": { "id": "buen-estado", "kind": "decision", "name": "¿Producto en buen estado?" }
  },
  {
    "op": "addElement",
    "element": { "id": "reembolso", "kind": "process", "name": "Procesar reembolso" }
  },
  {
    "op": "addElement",
    "element": { "id": "rechazar", "kind": "process", "name": "Rechazar solicitud" }
  },
  { "op": "addElement", "element": { "id": "fin", "kind": "end", "name": "Notificar cliente" } },
  {
    "op": "addRelation",
    "relation": { "id": "f1", "kind": "flow", "from": "solicitar", "to": "dentro-plazo" }
  },
  {
    "op": "addRelation",
    "relation": {
      "id": "f2",
      "kind": "flow",
      "from": "dentro-plazo",
      "to": "buen-estado",
      "label": "Sí"
    }
  },
  {
    "op": "addRelation",
    "relation": {
      "id": "f3",
      "kind": "flow",
      "from": "dentro-plazo",
      "to": "rechazar",
      "label": "No"
    }
  },
  {
    "op": "addRelation",
    "relation": {
      "id": "f4",
      "kind": "flow",
      "from": "buen-estado",
      "to": "reembolso",
      "label": "Sí"
    }
  },
  {
    "op": "addRelation",
    "relation": { "id": "f5", "kind": "flow", "from": "buen-estado", "to": "rechazar" }
  },
  {
    "op": "addRelation",
    "relation": { "id": "f6", "kind": "flow", "from": "reembolso", "to": "fin" }
  },
  {
    "op": "addRelation",
    "relation": { "id": "f7", "kind": "flow", "from": "rechazar", "to": "fin" }
  },
  { "op": "setLayout", "changes": { "direction": "right" } }
]
```

The output has a warning on `relations[4].label`: flow 'f5' leaves decision 'buen-estado'
without a label, so readers can't tell which answer it is. Fix it with `[{ "op": "updateRelation", "id": "f5", "changes": { "label": "No" } }]`, render
again, and check every decision now has labelled `Sí`/`No` branches.
