# 0002 — YAML diagram files validated by Zod

- Status: Accepted
- Date: 2026-12-02

## Context

The core rule of the project is "diagrams are code": each diagram is one text file, versioned in git,
and it is the single source of truth for the studio, the CLI, the MCP server and every export. The
file must be pleasant for a human to read and edit, give small diffs, and be easy for an AI agent to
produce correctly.

## Decision

- Each diagram is one **`*.diagram.yaml`** file.
- Its structure is defined once as a **Zod schema** in `packages/core`. TypeScript types are derived
  from it (`z.infer`), and a **JSON Schema** is generated from it for editor autocomplete and for
  agents.
- `core` writes files **deterministically**: fixed key order, stable formatting, LF line endings,
  UTF-8. Saving an unchanged document changes nothing in git.
- Meaning (`elements`, `relations`) is stored apart from layout (`layout.pinned` holds only boxes a
  human moved), so moving one box changes one line.
- The file carries `version: 1`; later format changes come with migrations.

## Alternatives considered

- **JSON**: simplest for machines, but no comments and noisier diffs.
- **Our own DSL** (like D2 or Mermaid syntax): compact, but means writing and maintaining a parser,
  editor support and error messages.
- **Hand-written JSON Schema + Ajv**: no Zod dependency, but types and schema would be written twice.
- **Storing layout for every node**: simple to render, but every auto-layout change would rewrite
  the whole file.

## Consequences

- One definition validates files, CLI input, MCP tool input and studio forms.
- Determinism needs care in `writeDiagram` and is enforced by byte-for-byte round-trip tests over
  `examples/`.
- YAML has pitfalls (e.g. `no` read as a boolean in old YAML 1.1); we use the `yaml` library in
  YAML 1.2 mode and quote strings where needed.
- Interop with Mermaid/PlantUML happens through importers and exporters, not the storage format.
