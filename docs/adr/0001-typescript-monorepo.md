# 0001 — TypeScript monorepo with pnpm workspaces

- Status: Accepted
- Date: 2026-12-02

## Context

Diagram Studio is four programs that must agree on one file format: the studio (browser), the
`dstudio` CLI (Node), the MCP server (Node) and the embed viewer (browser). If each had its own copy
of the format rules, they would drift apart and a file valid in one would break in another.

## Decision

- Write everything in **strict TypeScript**.
- Keep all packages in **one repository** (a monorepo) using **pnpm workspaces**: `packages/core`,
  `layout`, `render`, `cli`, `mcp-server`, `embed` and `apps/studio`.
- Packages depend on each other with `workspace:*`; nothing is published to npm to share code.
- `tsc -b` with project references builds packages in dependency order. Tests (Vitest) and type
  checks read sibling packages from source through path aliases, so they need no build step.
- Package code uses Node ES modules (`NodeNext`); `core` has no Node or DOM types, which enforces
  that it runs anywhere.

## Alternatives considered

- **Plain JavaScript**: faster to start, but a format change would only fail at runtime, in
  whichever program hit it first.
- **Separate repositories per program**: clear boundaries, but every format change needs coordinated
  releases across repos.
- **npm or Yarn workspaces**: workable; pnpm is faster, saves disk space and is strict about
  undeclared dependencies.
- **Nx / Turborepo**: useful at larger scale; unnecessary for seven packages today.

## Consequences

- A typo in the format breaks the build instead of a diagram.
- One `pnpm install`, one test command and one lint config for the whole project.
- Relative imports must end in `.js` (a NodeNext rule), which surprises newcomers.
- pnpm is a required tool (installed with `npm install -g pnpm@9.15.0` on this machine, as corepack
  failed with a signature error).
