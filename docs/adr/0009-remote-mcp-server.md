# 0009 — A remote MCP server: one tool set over stores, a stateless HTTP endpoint, OAuth resource server

- Status: Accepted
- Date: 2026-12-06

## Context

Task 8.2 puts the MCP server on the web, so Claude (as a custom connector) and other clients can
edit diagrams without anything installed. The local server reads and writes a folder and draws PNGs
with a native library; a serverless host such as Cloudflare Workers has neither a file system nor
native code, keeps no memory between requests, and forbids `eval`/`new Function`.

## Decision

- **One tool set, two stores.** The tools live in `tools.ts`, on top of a `DiagramStore` (`list`,
  `read`, `write`). The local server uses `FolderStore` (the workspace folder, unchanged behaviour);
  the remote one `GitHubStore` (the GitHub contents API: every write is a commit). The file-free
  agent helpers (`describeDiagram`, `applyOpsToText`, `AgentError`, …) moved from the CLI to core so
  both can use them.
- **Versions against lost updates.** Every read returns a version (GitHub's blob `sha`, a
  fingerprint on disk); writes pass it back and fail with "changed meanwhile" if it is stale.
- **Only diagram files.** Remote paths must be relative, without `..`, and end in `.diagram.yaml`
  (optionally under one folder), so a token for the repository cannot be used to read other files.
- **Stateless Streamable HTTP.** Each POST to `/mcp` gets a fresh server and the SDK's Web-standard
  transport (`Request` in, `Response` out, JSON responses, no sessions), which runs on Workers and,
  through a small adapter, on Node (`diagram-studio-mcp --http`).
- **What can't run there is left out.** No `render_png` or `export` remotely (native PNG, files);
  `show_diagram` draws in the conversation instead. JSON Schemas are checked with the SDK's
  `CfWorkerJsonSchemaValidator` (Ajv compiles code with `new Function`), and the layout package
  starts ELK on its in-thread path even where `self` exists without `document`.
- **OAuth as the MCP spec describes, as a resource server.** The server publishes Protected Resource
  Metadata (RFC 9728) naming an external authorization server, answers 401 with
  `WWW-Authenticate: Bearer resource_metadata="…"`, and accepts only JWTs from that issuer, for its
  own URL (audience), with the required scopes, verified against the issuer's JWKS (`jose`). Fixed
  bearer tokens are a simpler option; running without sign-in must be asked for explicitly.
- **The repository is reached with one server-side token** (a secret), not each user's own GitHub
  identity.

## Consequences

- Any OAuth provider that issues JWT access tokens with an audience works (Auth0, WorkOS, Okta,
  Keycloak, …); clients like Claude find it from the metadata. Providers without dynamic client
  registration need the client ID entered in the client by hand, where the client allows it.
- Everyone signed in edits as the server's GitHub identity; commits name the tool, not the person.
  Making the Worker its own authorization server that signs users in with GitHub (and uses their
  token, with their permissions) is the natural next step; it needs KV storage and was left out.
- The local server's behaviour is unchanged; its tests pass as they were.
- Tested: the stores, auth and the endpoint with an MCP client in tests; the Worker in workerd
  (`wrangler dev`) against a public repository. Not tested: a real deployment and Claude's connector
  sign-in.
