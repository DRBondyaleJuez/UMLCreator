# 0006 — One agent layer behind the CLI, the skill and the MCP server

- Status: Accepted
- Date: 2026-12-03

## Context

Agents reach Diagram Studio three ways: the `dstudio` CLI (scripts, CI, any agent with a shell), a
Claude Code skill (instructions that use the CLI), and an MCP server (Claude Code, Claude Desktop).
If each implemented "create a file", "apply operations" or "summarise a diagram" on its own, they
would drift: different defaults, different error messages, different bugs.

## Decision

- **One agent layer**, `packages/cli/src/agent.ts`: list types, schema per type, load, describe,
  create, parse operations, apply operations to a file. Errors are `AgentError`s that always carry a
  `fix`. The CLI commands and the MCP tools are thin wrappers around it.
- **The MCP server depends on `@diagram/cli`** for that layer and for PNG rendering, instead of a
  new shared package. Fewer packages; the dependency only goes one way.
- **stdio transport, one workspace root.** The server runs as a local process started by the app.
  Every path is resolved inside the root and anything outside is refused.
- **`render_png` returns the image to the model**, so an agent can look at what it drew and fix it,
  which the skill's loop requires.
- **New core operation `replaceDocument`** (added in task 3.5) and **`applyOps(..., { allowNewErrors })`**
  (task 3.4) keep the golden rule for whole-text edits and undo; agents use the other operations.

## Alternatives

- **A separate `@diagram/agent` package**: cleaner boundaries, one more package to build and wire.
  Worth doing if a third consumer appears.
- **Exposing raw file writes over MCP**: simplest, but agents would write YAML by hand and lose
  validation, did-you-mean suggestions and all-or-nothing batches.
- **HTTP/SSE transport now**: needed for a remote server (task 8.2), not for local apps.

## Consequences

- One fix or message change reaches the CLI, the skill and the MCP server together.
- `packages/mcp-server` pulls in the CLI's dependencies (commander, resvg), which it needs anyway
  for PNGs.
- The skill and the MCP server need `pnpm build` first; their docs say so.
