# Architecture Decision Records

An ADR is a short note that records one important decision: the situation, what we chose, what we
didn't choose and why, and what follows from it. They're numbered and never rewritten; a later ADR
can supersede an earlier one.

| #                                       | Decision                                                           | Status   |
| --------------------------------------- | ------------------------------------------------------------------ | -------- |
| [0001](0001-typescript-monorepo.md)     | TypeScript monorepo with pnpm                                      | Accepted |
| [0002](0002-yaml-files-zod.md)          | YAML diagram files validated by Zod                                | Accepted |
| [0003](0003-react-flow-canvas.md)       | React Flow as the editor canvas                                    | Accepted |
| [0004](0004-measure-then-layout.md)     | Measure text from font metrics; layout takes sizes                 | Accepted |
| [0005](0005-visual-tests-with-resvg.md) | Visual tests with resvg instead of a browser                       | Accepted |
| [0006](0006-agent-interfaces.md)        | One agent layer behind the CLI, the skill and the MCP server       | Accepted |
| [0007](0007-prerendered-viewer.md)      | The read-only viewer shows pre-rendered SVG                        | Accepted |
| [0008](0008-real-time-collaboration.md) | Real-time collaboration with Yjs rooms                             | Accepted |
| [0009](0009-remote-mcp-server.md)       | Remote MCP server: shared tools over stores, OAuth resource server | Accepted |
