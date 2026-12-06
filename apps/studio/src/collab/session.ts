/**
 * Joins the shared room of the open file when the server runs with `--collab`, and keeps it and the
 * studio's store in step.
 *
 * - Your edits: the store changes the document through core.applyOps as always; this file then
 *   writes the difference into the room's Y.Doc in one transaction (`writeToYDoc`), tagged as local.
 * - Other people's edits: Yjs delivers them as updates; the document is rebuilt and validated
 *   (`readFromYDoc`) and shown through `store.applyRemote`, which uses core.applyOps too.
 * - Saving is not done here: the store saves through the backend as usual, and the server writes
 *   the room's content once (see studioServer.ts).
 * - Presence (name, colour, pointer, selection) travels as Yjs "awareness": small messages that are
 *   shared while you are connected and never stored.
 *
 * Without `--collab` the backend has no `collab` address and nothing here ever runs.
 */
import {
  colorFor,
  LOCAL_ORIGIN,
  readFromYDoc,
  writeToYDoc,
  type Peer,
  type PresenceState,
} from '@diagram/collab';
import { writeDiagram } from '@diagram/core';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import type { StudioStore } from '../store.js';
import { collabStore } from './presence.js';

const NAME_KEY = 'dstudio.collab.name';

export interface CollabOptions {
  /** The WebSocket class to use (the browser's by default; tests pass the `ws` package's). */
  WebSocketPolyfill?: typeof WebSocket;
  /** Your display name; by default the one remembered in this browser, or a made-up one. */
  name?: string;
}

interface Session {
  key: string;
  setPointer(point: { x: number; y: number } | null): void;
  rename(name: string): void;
  leave(): void;
}

/** The running collaboration (the last one started), for the canvas and toolbar to talk to. */
let current: { setPointer: Session['setPointer']; rename: Session['rename'] } | null = null;

/** Tells the room where your pointer is, in diagram coordinates (null: it left the canvas). */
export function setLocalPointer(point: { x: number; y: number } | null) {
  current?.setPointer(point);
}

/** Changes the name others see, and remembers it in this browser. */
export function renameLocalUser(name: string) {
  current?.rename(name);
}

function rememberedName(): string | undefined {
  try {
    return globalThis.localStorage?.getItem(NAME_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function remember(name: string) {
  try {
    globalThis.localStorage?.setItem(NAME_KEY, name);
  } catch {
    // Private mode and the like: the name just won't be remembered.
  }
}

/**
 * Starts watching the store; joins and leaves rooms as files open and close. Returns a function
 * that stops everything.
 */
export function startCollab(store: StudioStore, options: CollabOptions = {}): () => void {
  let active: Session | null = null;
  const join = (url: string, path: string): Session => {
    const ydoc = new Y.Doc();
    const provider = new WebsocketProvider(url, encodeURIComponent(path), ydoc, {
      // Everything goes through the server, so one path carries every update and save.
      disableBc: true,
      ...(options.WebSocketPolyfill
        ? { WebSocketPolyfill: options.WebSocketPolyfill as never }
        : {}),
    });
    const awareness = provider.awareness;
    const baseline = store.getState().text();
    let synced = false;
    let pulling = false;
    let applying = false;

    const me = {
      name: options.name ?? rememberedName() ?? `Guest ${100 + Math.floor(Math.random() * 900)}`,
      color: colorFor(ydoc.clientID),
    };
    const local: PresenceState = { user: me, pointer: null, selection: store.getState().selection };
    awareness.setLocalState(local);
    collabStore.setState({ status: 'connecting', room: path, me, peers: [] });

    const push = () => {
      const { doc, leadingComment } = store.getState();
      if (doc) writeToYDoc(ydoc, doc, { leadingComment, origin: LOCAL_ORIGIN });
    };

    /** Shows the room's content in the studio if it differs from what the studio has. */
    const pull = () => {
      pulling = false;
      const read = readFromYDoc(ydoc);
      const state = store.getState();
      if (!read.doc || state.path !== path) return;
      if (writeDiagram(read.doc, { leadingComment: read.leadingComment }) === state.text()) return;
      applying = true;
      try {
        state.applyRemote(read.doc, read.leadingComment);
      } finally {
        applying = false;
      }
    };

    ydoc.on('update', (_update: Uint8Array, origin: unknown) => {
      if (origin === LOCAL_ORIGIN || !synced || pulling) return;
      pulling = true;
      queueMicrotask(pull); // several updates in one burst are shown once
    });

    provider.on('sync', (isSynced: boolean) => {
      if (!isSynced || synced) return;
      synced = true;
      collabStore.setState({ status: 'online' });
      if (!readFromYDoc(ydoc).doc) {
        push(); // the server could not seed the room (the file was unreadable): start it here
        return;
      }
      if (store.getState().text() !== baseline) {
        store.setState({
          message:
            'You edited while connecting; the shared version replaced your change. Make it again.',
        });
      }
      pull();
    });
    provider.on('status', ({ status }: { status: string }) => {
      if (status === 'connected')
        collabStore.setState({ status: synced ? 'online' : 'connecting' });
      else collabStore.setState({ status: status === 'connecting' ? 'connecting' : 'offline' });
    });

    const updatePeers = () => {
      const peers: Peer[] = [];
      for (const [clientId, state] of awareness.getStates()) {
        const shared = state as Partial<PresenceState>;
        if (clientId === ydoc.clientID || !shared.user) continue;
        peers.push({
          clientId,
          user: shared.user,
          pointer: shared.pointer ?? null,
          selection: shared.selection ?? [],
        });
      }
      peers.sort((a, b) => a.clientId - b.clientId);
      collabStore.setState({ peers });
    };
    awareness.on('change', updatePeers);

    const unsubscribe = store.subscribe((state, previous) => {
      // Only while this file is the open one: when another file opens, the store changes `path`
      // and `doc` together, and the old room must not receive the new file's content.
      if (state.path !== path) return;
      if (state.doc && state.doc !== previous.doc && synced && !applying) push();
      if (state.selection !== previous.selection) {
        awareness.setLocalStateField('selection', state.selection);
      }
    });

    return {
      key: `${url}|${path}`,
      setPointer(point) {
        awareness.setLocalStateField('pointer', point);
      },
      rename(name) {
        const trimmed = name.trim();
        if (!trimmed) return;
        remember(trimmed);
        me.name = trimmed;
        awareness.setLocalStateField('user', { ...me });
        collabStore.setState({ me: { ...me } });
      },
      leave() {
        unsubscribe();
        awareness.off('change', updatePeers);
        awareness.setLocalState(null);
        provider.destroy();
        ydoc.destroy();
        collabStore.setState({ status: 'off', room: null, me: null, peers: [] });
      },
    };
  };

  const sync = () => {
    const { backend, doc, path } = store.getState();
    const url = backend?.collab?.url;
    const key = url && doc && path ? `${url}|${path}` : null;
    if (key === (active?.key ?? null)) return;
    active?.leave();
    active = null;
    if (key && url && path) active = join(url, path);
  };
  const stop = store.subscribe(sync);
  const api = {
    setPointer: (point: { x: number; y: number } | null) => active?.setPointer(point),
    rename: (name: string) => active?.rename(name),
  };
  current = api;
  sync();
  return () => {
    stop();
    active?.leave();
    active = null;
    if (current === api) current = null;
  };
}
