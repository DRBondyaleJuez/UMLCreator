/**
 * Who else is in the open diagram. The session (session.ts) fills this store from Yjs awareness;
 * the toolbar and the canvas read it.
 */
import type { Peer } from '@diagram/collab';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

export type CollabStatus = 'off' | 'connecting' | 'online' | 'offline';

export interface CollabState {
  status: CollabStatus;
  /** The room (file path) joined, or null. */
  room: string | null;
  me: { name: string; color: string } | null;
  /** Everybody else in the room who has announced themselves, by client id. */
  peers: Peer[];
}

export const collabStore = createStore<CollabState>()(() => ({
  status: 'off',
  room: null,
  me: null,
  peers: [],
}));

export function useCollab<T>(selector: (state: CollabState) => T): T {
  return useStore(collabStore, selector);
}
