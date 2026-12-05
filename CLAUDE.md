# Diagram Studio

A diagramming tool for explaining codebases. Humans edit in a web studio; AI agents edit through a CLI, a skill and an MCP server. All share one file format.

- Brief: docs/brief.md
- Roadmap with every subtask, prompt and commit message: docs/roadmap.md (tick tasks as they're done)
- Acceptance examples (the five diagrams from the course PDF _Introducción a UML_): docs/reference/uml-examples.md

## Golden rules

- The \*.diagram.yaml file is the single source of truth. Never store diagram state anywhere else.
- Every change to a diagram goes through core.applyOps. No direct mutation in UI, CLI or MCP code.
- Output must be deterministic: same input, same file, same SVG.
- The canvas and the SVG renderer use the same theme tokens from packages/render.
- Keep packages/core free of UI and Node-only APIs.
- Files are UTF-8. Example labels are in Spanish (accents, ¿ ¡ ñ) and must survive every step.

## Layout

packages/core | layout | render | cli | mcp-server | embed, apps/studio | site, skills/, examples/, docs/ (brief.md, roadmap.md, format.md, reference/, adr/)

## Commands

- pnpm install / pnpm dev (studio) / pnpm test / pnpm lint / pnpm typecheck / pnpm build / pnpm format
- pnpm dstudio validate|render ... (CLI from source; `--json` on every command) / pnpm bench (layout timing)
- pnpm dev:site (hosted viewer, /demo/ shows embedding) / pnpm viewer (regenerate the inlined viewer after editing packages/embed/browser/viewer.ts)
- Tests and typecheck read @diagram/\* packages from source (aliases in vitest.config.ts and tsconfig.check.json); only `pnpm build` needs dist/.
- Package code uses NodeNext ESM: relative imports end in `.js` (e.g. `./schema.js`).

## Conventions

- TypeScript strict, ESM, named exports.
- Zod schemas live in core; derive types with z.infer.
- Tests next to code (\*.test.ts); update snapshots only on purpose.
- Conventional Commits; one roadmap subtask per commit.
- New architectural decisions get an ADR in docs/adr/.

## The person I work with

Learning as we build: explain new terms briefly and say how to verify each change.
Environment: Windows 11, PowerShell, Node 22, pnpm 9.15 (installed with npm; corepack fails on this machine).
