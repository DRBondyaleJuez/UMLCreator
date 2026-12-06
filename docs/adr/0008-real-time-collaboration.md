# 0008 — Real-time collaboration with Yjs rooms

- Status: Accepted
- Date: 2026-12-06

## Context

Task 8.5 asks for optional collaboration: two browser windows edit the same diagram without
conflicts, with other people's pointers and selections visible, and saving must still write the
deterministic `.diagram.yaml`. The file stays the single source of truth, and every change still goes
through `core.applyOps`. Without `--collab` nothing may change.

## Decision

- **Yjs, with the diagram split into mergeable pieces** (`packages/collab/src/ydoc.ts`). Yjs is a
  library where each person holds a copy of shared data and exchanges small updates; all copies end
  equal whatever the order (a CRDT). One `Y.Doc` per file, the room name is the file's path:
  - `meta`: the top-level fields (title, type, style, steps...), one JSON value per key;
  - `pins`: id to `{x, y}`, so two people dragging different boxes never overwrite each other;
  - `elements` and `relations`: `Y.Map` from id to a `Y.Map` of that item's fields, so edits to
    different items, or to different fields of one item, both survive;
  - `elementOrder` and `relationOrder`: `Y.Array` of ids for document order; two simultaneous
    insertions land in the same order on every copy.
- **Edit flow.** The store applies core operations exactly as before. A listener then writes the
  difference between the old and new document into the `Y.Doc` in one transaction (`writeToYDoc`,
  origin `local`). Updates from others rebuild the document (`readFromYDoc`), validate it with the
  Zod schema, and reach the store through `applyRemote`, which uses the `replaceDocument` operation
  with `allowNewErrors` (the same as a change made on disk) and is not an undo step. Relations whose
  end was deleted by someone else at the same moment, and `parent` links to deleted elements, are
  dropped on rebuild; every copy does the same, so they still agree.
- **Undo stays local.** The undo stack is the existing one: a list of inverse operations. Applying
  your inverse on top of the shared state undoes your change without touching others' edits. If the
  thing it needs was removed by someone else, undo reports "Can't undo". The one exception is a
  whole-text edit in the source panel, whose inverse is the whole previous document.
- **Our own small server logic instead of `y-websocket`'s.** `y-websocket` 3.x is client-only;
  its server moved to `@y/websocket-server`, which requires Yjs 14 (still a pre-release). So the
  studio uses the `y-websocket` 3.1.0 client, and `packages/collab/src/rooms.ts` is the server side:
  about 150 lines on the stable `y-protocols` 1.0.7 helpers (sync and awareness messages), with no
  `ws` import, so it is easy to test. The CLI hosts it on the studio's own HTTP server at
  `/collab/<url-encoded path>`; the existing `/api/watch` socket moved to the same upgrade router.
  All versions are pinned: `yjs` 13.6.33, `y-websocket` 3.1.0, `y-protocols` 1.0.7, `lib0` 0.2.120.
- **The server seeds a room from the file** the first time someone opens it, and sends the full
  state before the client counts as synced, so two people joining never both seed.
- **Who saves: the server, once.** In collab mode the studio's save still goes through the backend
  (`PUT /api/file`), but with a header that makes the server write the room's current canonical text
  (`writeDiagram`) and ignore the body. The server remembers what it last wrote and skips a save of
  identical content, so when every studio autosaves after the same edit the file is written once.
  Writes are atomic (temporary file, then rename), as before.
- **Live reload does not fight the room.** For a file with an open room, the file watcher ignores
  the server's own writes, and a change made by someone else (an agent through the CLI or MCP, a text
  editor) is merged into the room as an ordinary update, so it reaches every studio as a remote edit
  and no "changed on disk" conflict appears. A plain `PUT` without the header counts as such a change.
- **Presence uses Yjs awareness** (`y-protocols/awareness`): name, colour, pointer in diagram
  coordinates and selected ids. Awareness is never saved and disappears when the connection closes.
  The canvas draws pointers and selection outlines in the viewport layer of React Flow.
- **Off by default.** `dstudio studio --collab` turns it on. `/api/workspace` then reports
  `collab: true` and the studio opens one WebSocket per open file. Without the flag the server has no
  `/collab` path and the studio never opens a collaboration socket.

## Alternatives

- **Share the YAML text (`Y.Text`)**: easiest, but merging characters can produce invalid YAML, and
  formatting would depend on who typed last.
- **Send core operations to a server and apply them in order** (operational transform): needs a
  transform function for every operation pair; the CRDT gets convergence from the library.
- **One `Y.Map` of whole JSON items**: simpler, but two edits to the same element, such as a rename
  and a description, would drop one.
- **`@y/websocket-server`** (the official server): needs the unreleased Yjs 14 and an old `ws` 6.
  Staying on `y-websocket` 2.x for its bundled server would pin the client to the old line too.
- **Each studio saves its own copy**: N writes per edit, and a stale copy could overwrite newer work.

## Consequences

- A new package, `@diagram/collab`, with no Node or DOM code; the CLI depends on it and so does the
  studio.
- Concurrent edits to the same field keep one of the two values (last writer by Yjs rules), not both.
- There is no authentication: anyone who can reach the port can edit. It binds to 127.0.0.1; expose
  it only on a network you trust.
- Rooms stay in memory until the server stops; a room is not rebuilt if the file is replaced by an
  invalid one.
- Edits made in the moment between opening a file and the first sync are replaced by the shared
  version (the studio says so).
