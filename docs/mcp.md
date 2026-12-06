# The Diagram Studio MCP server

MCP (Model Context Protocol) lets AI apps call tools on your machine. The Diagram Studio MCP server
gives Claude tools to create, edit, check and draw `*.diagram.yaml` files in one folder, the
**workspace**. It never reads or writes outside that folder.

## Build it once

```powershell
pnpm install
pnpm build
```

The server is then `packages/mcp-server/dist/bin.js`. It takes `--root <folder>` (or the
`DIAGRAM_STUDIO_ROOT` environment variable); without either, the workspace is the folder it was
started from.

## Claude Code

In the project you want diagrams in, run (with your own path to this repo):

```powershell
claude mcp add diagram-studio -- node "C:/path/to/UMLCreator/packages/mcp-server/dist/bin.js" --root .
```

Check it with `claude mcp list`, or `/mcp` inside Claude Code. Then ask, for example, "diagram this
repo's packages", or pick the **diagram-this-repo** prompt. The skill (`pnpm dstudio
install-skill`) is a lighter alternative that uses the CLI instead of MCP; you can have both.

## Claude Desktop

Add this to `claude_desktop_config.json` (Settings → Developer → Edit config), then restart:

```json
{
  "mcpServers": {
    "diagram-studio": {
      "command": "node",
      "args": [
        "C:/path/to/UMLCreator/packages/mcp-server/dist/bin.js",
        "--root",
        "C:/path/to/your/project"
      ]
    }
  }
}
```

## On the web

The same tools can run as a remote server (Streamable HTTP, diagrams in a GitHub repository,
OAuth sign-in): see [remote-mcp.md](remote-mcp.md).

## While developing this repo

`pnpm mcp --root examples` runs the server from source. To try tools by hand, use the MCP
Inspector: `npx @modelcontextprotocol/inspector node packages/mcp-server/dist/bin.js --root examples`.

## Tools

| Tool              | Does                                                                      |
| ----------------- | ------------------------------------------------------------------------- |
| `list_types`      | diagram types with their element and relation kinds                       |
| `get_schema`      | JSON Schema of the format, for one type or all                            |
| `list_diagrams`   | every `*.diagram.yaml` in the workspace                                   |
| `read_diagram`    | compact summary (ids, kinds, names, relations, problems), optionally YAML |
| `create_diagram`  | a new empty diagram file                                                  |
| `apply_ops`       | edit operations, all or nothing; rejected batches explain the fix         |
| `validate`        | problems with suggested fixes                                             |
| `auto_layout`     | forget hand-placed positions, optionally change direction                 |
| `render_png`      | the diagram as an image, returned to the model so it can look at it       |
| `export`          | write an SVG, PNG or HTML file into the workspace                         |
| `show_diagram`    | show the diagram to the user as a live view in the conversation           |
| `explain_element` | what one element or relation is and what it connects to                   |

## Live diagrams in the conversation (MCP App)

In hosts that support **MCP Apps** (the `io.modelcontextprotocol/ui` extension; Claude Desktop
does), `show_diagram` opens an interactive view right in the conversation: pan by dragging,
Ctrl/⌘ + wheel to zoom, step through the story, follow the app's light or dark theme. Clicking an
element opens its details (from `explain_element`) with an **Ask Claude about this** button that
sends the question to the chat. Hosts without MCP Apps get a one-line text summary instead.

Try it in Claude Desktop after setting the server up as above: _"Show me
examples/class-tienda-pedidos.diagram.yaml"_.

How it works: the view is one HTML page, the `ui://diagram-studio/viewer.html` resource. It holds
the embed viewer plus the ext-apps client, bundled from `packages/mcp-server/app/view.ts` into
`src/appView.generated.ts`. Run `pnpm --filter @diagram/mcp-server app` after changing the view
or `packages/embed/browser/viewer.ts`; a test fails while the bundle is stale. The drawing itself
is made on the server and fetched by the view through `get_diagram_view`, a tool only the view can
call, so neither the layout engine nor the SVG passes through the conversation.

**Resources:** `diagram-studio://schema` (the JSON Schema), `diagram-studio://examples/{name}`
(the example diagrams) and `diagram://workspace/{path}` (each diagram in the workspace).

**Prompt:** `diagram-this-repo`, with an optional `focus` ("the packages and their dependencies").

The tools use the same functions as the `dstudio` CLI (`packages/cli/src/agent.ts`), so both give
the same results and error messages, and every edit goes through `core.applyOps`.
