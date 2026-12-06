# Diagram Studio

[![CI](https://github.com/DRBondyaleJuez/UMLCreator/actions/workflows/ci.yml/badge.svg)](https://github.com/DRBondyaleJuez/UMLCreator/actions/workflows/ci.yml)

A diagramming tool for explaining codebases. Humans edit diagrams in a web studio; AI agents
(Claude Code, Claude Desktop) edit the same files through a CLI, a skill and an MCP server. Every
diagram is one `*.diagram.yaml` file in your repo: the single source of truth.

Status: early development. See [docs/roadmap.md](docs/roadmap.md) for what's done and what's next.

## Getting started

Requires Node.js 22+ and pnpm 9.

```sh
pnpm install      # install dependencies for every package
pnpm test         # run all tests (Vitest)
pnpm lint         # check code with ESLint
pnpm typecheck    # check types across the repo
pnpm build        # compile packages to dist/ and bundle the studio
pnpm dev          # start the studio at http://localhost:5173
pnpm format       # format everything with Prettier
pnpm bench        # time the auto-layout on bigger graphs
```

## The `dstudio` command

From the repo root, `pnpm dstudio` runs the CLI straight from source:

```sh
pnpm dstudio validate examples/*.diagram.yaml          # list issues with fixes; exit 1 on errors
pnpm dstudio render examples/class-tienda-pedidos.diagram.yaml             # writes examples/class-tienda-pedidos.svg
pnpm dstudio render examples/flowchart-devolucion.diagram.yaml --out proceso.png --theme dark
pnpm dstudio render --help                             # every option
```

To edit a folder of diagrams in the studio with **live reload** (changes made by the CLI, an agent or a
text editor appear on the canvas within a second), build once and run:

```sh
pnpm build
pnpm dstudio studio docs/diagrams      # then open http://127.0.0.1:4321
```

Add `--collab` (`pnpm dstudio studio docs/diagrams --collab`) to let several people edit the same
diagram at once: open the address in two windows and each sees the other's changes, pointer and
selection. Saving still writes the usual deterministic `.diagram.yaml`. Off by default; there is no
login, so use it on a network you trust. Design: [ADR 0008](docs/adr/0008-real-time-collaboration.md).

Commands for agents (and scripts) that change diagrams without writing YAML:

```sh
pnpm dstudio types --json                              # diagram types and their kinds
pnpm dstudio schema class                              # JSON Schema of one type
pnpm dstudio new docs/pagos.diagram.yaml --type class --title "Pagos"
pnpm dstudio ops docs/pagos.diagram.yaml --ops '[{"op":"addElement","element":{"id":"pago","kind":"class","name":"Pago"}}]'
pnpm dstudio describe docs/pagos.diagram.yaml --json   # ids, kinds, names, relations, problems
pnpm dstudio import mermaid diagrama.mmd               # Mermaid in (flowchart, class, sequence)
pnpm dstudio import deps . --out docs/deps.diagram.yaml          # workspace packages and their dependencies
pnpm dstudio import classes packages/core/src --out docs/classes.diagram.yaml   # TypeScript classes/interfaces (--all, --types, --max)
pnpm dstudio import db prisma/schema.prisma --out docs/db.diagram.yaml          # Prisma or SQL DDL as an ER diagram
pnpm dstudio export docs/pagos.diagram.yaml --format mermaid   # and out
pnpm dstudio import plantuml diagrama.puml            # PlantUML in (class, sequence)
pnpm dstudio export docs/pagos.diagram.yaml --format drawio    # draw.io (diagrams.net) XML
pnpm dstudio export docs/pagos.diagram.yaml --format animated-svg   # steps as a looping SVG
pnpm dstudio export docs/pagos.diagram.yaml --format html   # one interactive page, works offline
pnpm dstudio render docs/pagos.diagram.yaml --embed-source  # pagos.diagram.svg: drop it on the studio to edit
```

For Claude Code and Claude Desktop there is also an MCP server: see [docs/mcp.md](docs/mcp.md).
To run it on the web (Cloudflare Workers, diagrams kept in a GitHub repository), see [docs/remote-mcp.md](docs/remote-mcp.md).
To show diagrams in other pages (a `<diagram-view>` tag or an iframe), see [docs/embed.md](docs/embed.md).
To render diagrams in GitHub Actions and get before/after images on pull requests, see [docs/ci.md](docs/ci.md).
To let Claude Code make diagrams in another project with the CLI instead, install the skill there (after `pnpm build`):

```sh
pnpm dstudio install-skill --dir C:/path/to/project/.claude/skills
```

Every command takes `--json` for machine-readable output. Exit codes: `0` success, `1` the diagram
has errors, `2` a file couldn't be read or written or the command line was wrong. PNGs are drawn
with [resvg](https://github.com/linebender/resvg) and the embedded Inter font, so they look the same
on every machine.

## The hosted site

[drbondyalejuez.github.io/UMLCreator](https://drbondyalejuez.github.io/UMLCreator/) shows the
example gallery and these docs, and opens any diagram on the web by its address: share
`https://drbondyalejuez.github.io/UMLCreator/view/?src=<https address of a .diagram.yaml>` (a
GitHub file page or raw URL works). It is built from `apps/site` and published to GitHub Pages
on every push to main (`.github/workflows/site.yml`); `pnpm dev:site` runs it locally.

## Repository layout

| Folder                | What it is                                                        |
| --------------------- | ----------------------------------------------------------------- |
| `packages/core`       | Diagram schema, YAML read/write, validation, edit operations      |
| `packages/layout`     | Automatic layout (ELK and dedicated layouts)                      |
| `packages/render`     | Document + layout → SVG, themes                                   |
| `packages/cli`        | The `dstudio` command-line tool                                   |
| `packages/mcp-server` | MCP server exposing diagram tools to AI agents                    |
| `packages/embed`      | Read-only viewer (web component, iframe)                          |
| `apps/studio`         | The editor (Vite + React)                                         |
| `apps/site`           | Hosted site: gallery, `/view`, `/embed`, docs, `diagram-view.js`  |
| `examples/`           | One example `.diagram.yaml` per diagram type                      |
| `docs/`               | Brief, roadmap, file format, decisions (ADRs), reference examples |

## Config files, explained

| File                       | Purpose                                                                                             |
| -------------------------- | --------------------------------------------------------------------------------------------------- |
| `package.json`             | Root scripts (`pnpm test`, ...) and the shared dev tools. `private: true` stops it being published. |
| `pnpm-workspace.yaml`      | Lists the folders that hold packages, so they can depend on each other with `workspace:*`.          |
| `tsconfig.base.json`       | TypeScript rules shared by every package (strict mode, Node ES modules).                            |
| `tsconfig.json`            | Build entry: `tsc -b` compiles each package in dependency order into its `dist/`.                   |
| `tsconfig.check.json`      | Type-checks all package code and tests from source, without writing files.                          |
| `packages/*/tsconfig.json` | Per-package build settings and which other packages it references.                                  |
| `vitest.config.ts`         | Test runner config; maps `@diagram/*` imports to package source so tests need no build.             |
| `eslint.config.js`         | Lint rules (bug-prone patterns), with React rules for the studio.                                   |
| `.prettierrc.json`         | Code formatting style (Prettier).                                                                   |
| `.gitattributes`           | Forces LF line endings, so files are byte-identical on Windows, macOS and Linux.                    |
| `.editorconfig`            | Basic editor settings (UTF-8, LF, 2-space indent).                                                  |
