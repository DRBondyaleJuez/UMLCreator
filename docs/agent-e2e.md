# End-to-end agent scenario: Claude diagrams this repo

This is the phase 4 exit check: in Claude Code, "diagram this repo's packages" produces a valid
file, and you watch it appear in the studio. The same tool calls run automatically in
`packages/mcp-server/src/e2e.test.ts`, which starts the real MCP server as a separate process.

The roadmap asks for a component diagram. Component diagrams arrive in task 5.1, so for now each
package is a class box with the «package» stereotype, and "uses" is a `dependency` relation. The
result is [docs/diagrams/packages.diagram.yaml](diagrams/packages.diagram.yaml).

## 1. Set up (once)

```powershell
pnpm install
pnpm build
claude mcp add diagram-studio -- node "$PWD/packages/mcp-server/dist/bin.js" --root .
```

In a second terminal, open the studio on the folder the diagram will go to:

```powershell
pnpm dstudio studio docs/diagrams
```

and open <http://127.0.0.1:4321>.

## 2. Ask Claude

Start `claude` in the repo and type:

> Diagram this repo's packages and how they depend on each other. Save it as
> docs/diagrams/packages.diagram.yaml.

(Or pick the MCP prompt **diagram-this-repo** with focus "the packages and their dependencies".)

## 3. What Claude does, and what you see

| Step | Tool call                                   | Result                                                                          |
| ---- | ------------------------------------------- | ------------------------------------------------------------------------------- |
| 1    | `list_types`                                | learns `class` has a `dependency` relation                                      |
| 2    | (reads `packages/*/package.json`)           | finds 6 packages and their `@diagram/*` dependencies                            |
| 3    | `create_diagram` (type `class`)             | the empty file appears in the studio's file list                                |
| 4    | `apply_ops` with all elements and relations | if an id is mistyped (`cor`), the batch is **rejected**: "Did you mean 'core'?" |
| 5    | `apply_ops` again, corrected                | the canvas fills in; every box flashes green with "edited by agent"             |
| 6    | `render_png`                                | Claude looks at the picture: many dashed arrows, no legend                      |
| 7    | `apply_ops`: legend on, direction `right`   | the canvas re-lays out left to right, legend added                              |
| 8    | `validate`                                  | `ok: true`, no issues                                                           |

Claude then reports the file path. Nothing was written by hand: every change went through
`core.applyOps`, so a mistake was rejected with a fix instead of corrupting the file.

## 4. Check it yourself

```powershell
pnpm dstudio validate docs/diagrams/packages.diagram.yaml
pnpm dstudio render docs/diagrams/packages.diagram.yaml --format png --out packages.png
pnpm vitest run packages/mcp-server/src/e2e.test.ts
```

The test asserts the final file is valid and contains the 6 packages (`core`, `layout`, `render`,
`cli`, `mcp-server`, `embed`) with one dependency per `@diagram/*` dependency in their manifests.

## What this run found

Rendering the packages diagram showed lines doubling back even with `direction: right`: the
layout's cycle breaking reversed every line that pointed to an element listed earlier in the file.
It now only breaks real loops (commit `fix(layout): break only real loops…`), with a regression
test. Writing the operations from PowerShell also showed that `--ops @file` failed on files that
start with a byte-order mark; the CLI now accepts them.
