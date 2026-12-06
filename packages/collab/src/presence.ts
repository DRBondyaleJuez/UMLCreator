/** What each person shares through Yjs "awareness": who they are, and where they are working. */
export interface PresenceState {
  user: { name: string; color: string };
  /** Pointer position in diagram coordinates, or null when it is outside the canvas. */
  pointer: { x: number; y: number } | null;
  /** Ids of the elements and relations they have selected. */
  selection: string[];
}

/** Another person in the same diagram. */
export interface Peer extends PresenceState {
  clientId: number;
}

/** Colours for people's pointers and outlines; readable on light and dark canvases. */
export const COLLAB_COLORS = [
  '#e5484d',
  '#f76b15',
  '#d6a100',
  '#30a46c',
  '#0091ff',
  '#8e4ec6',
  '#e93d82',
  '#12a594',
] as const;

/** A stable colour for a number (a client id), so the same person keeps their colour. */
export function colorFor(seed: number): string {
  return COLLAB_COLORS[Math.abs(seed) % COLLAB_COLORS.length] as string;
}
