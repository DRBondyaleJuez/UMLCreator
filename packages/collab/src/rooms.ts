/**
 * The server side of collaboration: one "room" per diagram file, each holding a Y.Doc that every
 * connected studio shares.
 *
 * This speaks the same small protocol as the `y-websocket` client (the studio uses that package):
 * binary messages that are either *sync* (exchange Yjs updates) or *awareness* (who is here, where
 * their pointer is, what they have selected; it is never saved). `y-websocket` 3 no longer ships a
 * server, and its replacement targets the unreleased Yjs 14, so the ~100 lines of server logic live
 * here, built on the stable `y-protocols` helpers. See docs/adr/0008-real-time-collaboration.md.
 *
 * The code does not import `ws` or Node APIs: a connection is anything with `send` and `close`.
 */
import { readDiagram, writeDiagram, type DiagramDocument } from '@diagram/core';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { isEmptyYDoc, readFromYDoc, writeToYDoc } from './ydoc.js';

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
const MESSAGE_QUERY_AWARENESS = 3;

/** Transaction origins on the server, so listeners can tell who changed a room. */
export const SEED_ORIGIN = 'seed';
export const DISK_ORIGIN = 'disk';

/** What the server needs from a connection (a `ws` WebSocket fits). */
export interface CollabConnection {
  send(data: Uint8Array): void;
  close(): void;
}

export interface Connected {
  /** Call with every binary message received from the client. */
  message(data: Uint8Array): void;
  /** Call once when the connection closes. */
  close(): void;
}

export interface LoadedDiagram {
  doc: DiagramDocument;
  leadingComment: string | undefined;
}

export interface CollabRoomsOptions {
  /** Reads the room's diagram from disk the first time the room opens; null for an empty room. */
  load(room: string): Promise<LoadedDiagram | null>;
  /** Called after a room is created and seeded, with its canonical text. */
  onOpen?(room: string, text: string | null): void;
}

interface Room {
  name: string;
  ydoc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  connections: Map<CollabConnection, Set<number>>;
  ready: Promise<void>;
}

/** The canonical file text of a room, or null while it holds no valid diagram. */
export function roomText(ydoc: Y.Doc): string | null {
  const { doc, leadingComment } = readFromYDoc(ydoc);
  return doc ? writeDiagram(doc, { leadingComment }) : null;
}

export class CollabRooms {
  private readonly rooms = new Map<string, Room>();

  constructor(private readonly options: CollabRoomsOptions) {}

  /** Names of the rooms that are open (someone has connected since the server started). */
  names(): string[] {
    return [...this.rooms.keys()].sort();
  }

  has(room: string): boolean {
    return this.rooms.has(room);
  }

  /** The room's current canonical text, once it is open and seeded; otherwise null. */
  text(room: string): string | null {
    const found = this.rooms.get(room);
    return found ? roomText(found.ydoc) : null;
  }

  /**
   * Shows a version written on disk by someone else (an agent, the CLI, a text editor) to everyone
   * in the room. Returns false when the room is not open or already shows that content.
   */
  applyDisk(room: string, text: string): boolean {
    const found = this.rooms.get(room);
    if (!found) return false;
    const read = readDiagram(text);
    if (!read.ok || !read.doc) return false;
    if (writeDiagram(read.doc, { leadingComment: read.leadingComment }) === roomText(found.ydoc)) {
      return false;
    }
    return writeToYDoc(found.ydoc, read.doc, {
      leadingComment: read.leadingComment,
      origin: DISK_ORIGIN,
    });
  }

  private open(name: string): Room {
    const existing = this.rooms.get(name);
    if (existing) return existing;
    const ydoc = new Y.Doc();
    const awareness = new awarenessProtocol.Awareness(ydoc);
    awareness.setLocalState(null); // The server is not a participant.
    const room: Room = {
      name,
      ydoc,
      awareness,
      connections: new Map(),
      ready: Promise.resolve(),
    };
    room.ready = (async () => {
      const loaded = await this.options.load(name).catch(() => null);
      if (loaded && isEmptyYDoc(ydoc)) {
        writeToYDoc(ydoc, loaded.doc, {
          leadingComment: loaded.leadingComment,
          origin: SEED_ORIGIN,
        });
      }
      this.options.onOpen?.(name, roomText(ydoc));
    })();

    // Every change to the document goes to every connection (the sender gets it back too, which
    // is harmless and keeps the code simple).
    ydoc.on('update', (update: Uint8Array) => {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      this.broadcast(room, encoding.toUint8Array(encoder));
    });
    awareness.on(
      'update',
      (
        { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
      ) => {
        const changed = [...added, ...updated, ...removed];
        // Remember which awareness ids each connection owns, to clear them when it leaves.
        const owned = origin ? room.connections.get(origin as CollabConnection) : undefined;
        if (owned) {
          added.forEach((id) => owned.add(id));
          removed.forEach((id) => owned.delete(id));
        }
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
        encoding.writeVarUint8Array(
          encoder,
          awarenessProtocol.encodeAwarenessUpdate(awareness, changed),
        );
        this.broadcast(room, encoding.toUint8Array(encoder));
      },
    );
    this.rooms.set(name, room);
    return room;
  }

  private broadcast(room: Room, data: Uint8Array) {
    for (const connection of room.connections.keys()) {
      try {
        connection.send(data);
      } catch {
        // A connection that cannot be written to is about to close; its close handler cleans up.
      }
    }
  }

  /**
   * Adds a client to a room (opening and seeding it first if needed). Messages received before
   * the room is ready are queued and handled in order.
   */
  connect(name: string, connection: CollabConnection): Connected {
    const room = this.open(name);
    room.connections.set(connection, new Set());
    let queue = room.ready.then(() => {
      // Greet the client: ask for what it has, and tell it who is here.
      const hello = encoding.createEncoder();
      encoding.writeVarUint(hello, MESSAGE_SYNC);
      syncProtocol.writeSyncStep1(hello, room.ydoc);
      connection.send(encoding.toUint8Array(hello));
      const states = room.awareness.getStates();
      if (states.size > 0) {
        const presence = encoding.createEncoder();
        encoding.writeVarUint(presence, MESSAGE_AWARENESS);
        encoding.writeVarUint8Array(
          presence,
          awarenessProtocol.encodeAwarenessUpdate(room.awareness, [...states.keys()]),
        );
        connection.send(encoding.toUint8Array(presence));
      }
    });
    const handle = (data: Uint8Array) => {
      if (!room.connections.has(connection)) return;
      const decoder = decoding.createDecoder(data);
      const encoder = encoding.createEncoder();
      switch (decoding.readVarUint(decoder)) {
        case MESSAGE_SYNC: {
          encoding.writeVarUint(encoder, MESSAGE_SYNC);
          syncProtocol.readSyncMessage(decoder, encoder, room.ydoc, connection);
          // Only a reply to a sync-step-1 has content beyond the message type.
          if (encoding.length(encoder) > 1) connection.send(encoding.toUint8Array(encoder));
          break;
        }
        case MESSAGE_AWARENESS:
          awarenessProtocol.applyAwarenessUpdate(
            room.awareness,
            decoding.readVarUint8Array(decoder),
            connection,
          );
          break;
        case MESSAGE_QUERY_AWARENESS: {
          encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
          encoding.writeVarUint8Array(
            encoder,
            awarenessProtocol.encodeAwarenessUpdate(room.awareness, [
              ...room.awareness.getStates().keys(),
            ]),
          );
          connection.send(encoding.toUint8Array(encoder));
          break;
        }
        default:
          break;
      }
    };
    return {
      message(data) {
        queue = queue.then(() => {
          try {
            handle(data);
          } catch {
            // A malformed message from one client must not stop the others.
          }
        });
      },
      close: () => {
        const owned = room.connections.get(connection);
        room.connections.delete(connection);
        if (owned && owned.size > 0) {
          awarenessProtocol.removeAwarenessStates(room.awareness, [...owned], null);
        }
      },
    };
  }

  /** Closes every connection and forgets the rooms. */
  close() {
    for (const room of this.rooms.values()) {
      for (const connection of room.connections.keys()) connection.close();
      room.connections.clear();
      room.awareness.destroy();
      room.ydoc.destroy();
    }
    this.rooms.clear();
  }
}
