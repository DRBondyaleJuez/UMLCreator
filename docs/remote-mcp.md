# The remote MCP server

The same diagram tools as the [local MCP server](mcp.md), served on the web over **Streamable
HTTP**, with the diagrams kept in a **GitHub repository**: every change an agent makes is a commit.
It runs on **Cloudflare Workers** (free plan is enough), so Claude can use it as a custom connector
with nothing installed.

Compared with the local server: no `render_png` or `export` (they need native code and files);
`show_diagram` shows the live diagram in the conversation instead. Only `*.diagram.yaml` files can
be read or written, optionally only under one folder.

## Try it on your machine first

```powershell
pnpm build
node packages/mcp-server/dist/bin.js --http --root examples
```

It serves the `examples` folder at `http://127.0.0.1:8787/mcp` (no sign-in on 127.0.0.1). Connect
the MCP Inspector (`npx @modelcontextprotocol/inspector`, transport "Streamable HTTP") or Claude
Code (`claude mcp add --transport http diagrams http://127.0.0.1:8787/mcp`) and call
`list_diagrams`. To serve beyond this machine, set `API_TOKENS` and pass `--host 0.0.0.0`; clients
then send `Authorization: Bearer <token>`.

## Deploy to Cloudflare Workers

1. **A GitHub token for the diagrams repository.** On GitHub: Settings → Developer settings →
   Fine-grained tokens → Generate. Repository access: only that repository; permissions:
   **Contents: Read and write**. (Read-only server for a public repository: skip the token.)
2. **Settings.** In `packages/mcp-server`, copy `wrangler.example.toml` to `wrangler.toml` and set
   `GITHUB_REPOSITORY`, `GITHUB_BRANCH` and, optionally, `DIAGRAM_FOLDER`.
3. **Sign-in** (the server refuses to start without one):
   - **OAuth**, needed for Claude custom connectors. Use an OAuth provider that issues JWT access
     tokens (Auth0, WorkOS AuthKit, Okta, Keycloak, …). Register an API/resource whose identifier
     (audience) is your server's URL, `https://<name>.<account>.workers.dev/mcp`, and set
     `AUTH_ISSUER` to the provider's issuer URL. If the provider's keys are not at
     `<issuer>/.well-known/jwks.json`, set `AUTH_JWKS_URL`. `AUTH_SCOPES` lists scopes every token
     must carry. Enable dynamic client registration if the provider offers it; otherwise create a
     client for Claude and enter its ID where the connector settings allow.
   - **Fixed tokens**, for clients that can send a header (Claude Code, scripts): remove
     `AUTH_ISSUER` and run `npx wrangler secret put API_TOKENS` (comma-separated).
4. **Deploy** from the repository root:

   ```powershell
   pnpm build
   cd packages/mcp-server
   npx wrangler secret put GITHUB_TOKEN
   npx wrangler deploy
   ```

   Wrangler prints the address. Open it: the page names the repository, the MCP URL and the
   sign-in server.

5. **Connect.** In Claude: Settings → Connectors → Add custom connector, URL
   `https://<name>.<account>.workers.dev/mcp`. Claude reads the server's metadata, sends you to the
   provider to sign in, and lists the tools. Claude Code with a fixed token:

   ```powershell
   claude mcp add --transport http diagrams https://<name>.<account>.workers.dev/mcp --header "Authorization: Bearer <token>"
   ```

## How sign-in works

The server is an OAuth **resource server**, as the MCP authorization spec describes:

- `GET /.well-known/oauth-protected-resource/mcp` returns its metadata: the resource URL and the
  authorization server that issues tokens for it.
- A request without a valid token gets `401` and
  `WWW-Authenticate: Bearer resource_metadata="…"`, which tells the client where to start.
- A token is accepted only if it is a JWT signed by the issuer's keys, issued by `AUTH_ISSUER`, for
  this server (audience = the `/mcp` URL, or `AUTH_AUDIENCE`), not expired, and with the
  `AUTH_SCOPES`. Missing scopes give `403 insufficient_scope`.

Everyone who signs in edits the repository through the server's one GitHub token, and commits say
which tool made them (`Diagram Studio: apply_ops docs/…`), not who. Why, and what comes next:
[ADR 0009](adr/0009-remote-mcp-server.md).

## Settings

| Variable                | Meaning                                                                     |
| ----------------------- | --------------------------------------------------------------------------- |
| `GITHUB_REPOSITORY`     | `owner/name` of the repository holding the diagrams                         |
| `GITHUB_TOKEN` (secret) | Contents read/write on it; without it, a public repository is read-only     |
| `GITHUB_BRANCH`         | Branch to read and commit to; default `main`                                |
| `DIAGRAM_FOLDER`        | Only diagrams under this folder                                             |
| `AUTH_ISSUER`           | OAuth: issuer URL of the authorization server (turns OAuth on)              |
| `AUTH_JWKS_URL`         | OAuth: where its signing keys are; default `<issuer>/.well-known/jwks.json` |
| `AUTH_AUDIENCE`         | OAuth: expected audience; default the `/mcp` URL                            |
| `AUTH_SCOPES`           | OAuth: space-separated scopes every token must have                         |
| `API_TOKENS` (secret)   | Fixed bearer tokens, comma-separated (when not using OAuth)                 |
| `AUTH_MODE`             | `oauth`, `token` or `none`; `none` must be set on purpose                   |
| `PUBLIC_URL`            | The public `/mcp` URL, if it differs from the address requests arrive at    |

Two agents editing the same file can't overwrite each other: the second write fails with "changed
meanwhile" and the agent reads the file again.
