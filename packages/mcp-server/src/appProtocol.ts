/** What the MCP App view and the server send each other (shared by app/view.ts and src/app.ts; types only). */

/** `show_diagram`'s structuredContent: which diagram the view should draw. */
export interface ShowTarget {
  path: string;
  /** From 1; unset shows the whole diagram. */
  step?: number;
  theme?: 'light' | 'dark';
  view?: string;
}

export interface RelatedItem {
  relation: string;
  kind: string;
  label?: string;
  /** The element at the other end. */
  other: { id: string; name: string };
}

/** `explain_element`'s structuredContent. */
export interface ElementDetails {
  path: string;
  id: string;
  /** element or relation */
  is: 'element' | 'relation';
  kind: string;
  name: string;
  description?: string;
  outgoing: RelatedItem[];
  incoming: RelatedItem[];
}
