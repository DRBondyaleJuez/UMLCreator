/**
 * Problems found in a diagram, in one shape for every consumer: the CLI prints them, the MCP
 * server returns them to agents, and the studio shows them as badges on the canvas.
 */
export type IssueSeverity = 'error' | 'warning';

export type IssueCode =
  | 'yaml-syntax'
  | 'not-a-mapping'
  | 'schema'
  | 'duplicate-id'
  | 'unknown-reference'
  | 'invalid-connection'
  | 'invalid-nesting'
  | 'invalid-fragment'
  | 'invalid-timeline'
  | 'invalid-tree'
  | 'invalid-step'
  | 'no-path'
  | 'unsupported-syntax'
  | 'stale-pin'
  | 'flow-structure'
  | 'invalid-operation';

export interface Issue {
  severity: IssueSeverity;
  code: IssueCode;
  /** Where in the document, e.g. `relations[1].to`; `$` is the whole document. */
  path: string;
  /** What is wrong, in a sentence a person or an agent can act on. */
  message: string;
  /** How to fix it, when there is a likely fix. */
  fix?: string;
  /** 1-based line in the YAML file, when the issue came from reading a file. */
  line?: number;
}

export type PathSegment = string | number;

/** `['relations', 1, 'to']` → `relations[1].to`; `[]` → `$`. */
export function formatPath(segments: readonly PathSegment[]): string {
  if (segments.length === 0) return '$';
  let out = '';
  for (const seg of segments) {
    if (typeof seg === 'number') out += `[${seg}]`;
    else if (/^[A-Za-z_$][\w$-]*$/.test(seg)) out += out ? `.${seg}` : seg;
    else out += `[${JSON.stringify(seg)}]`;
  }
  return out;
}

/** Inverse of formatPath: `relations[1].to` → `['relations', 1, 'to']`. */
export function parsePath(path: string): PathSegment[] {
  if (path === '$' || path === '') return [];
  const segments: PathSegment[] = [];
  const re = /([A-Za-z_$][\w$-]*)|\[(\d+)\]|\[("(?:[^"\\]|\\.)*")\]/g;
  for (const m of path.matchAll(re)) {
    if (m[1] !== undefined) segments.push(m[1]);
    else if (m[2] !== undefined) segments.push(Number(m[2]));
    else if (m[3] !== undefined) segments.push(JSON.parse(m[3]) as string);
  }
  return segments;
}

export function hasErrors(issues: readonly Issue[]): boolean {
  return issues.some((i) => i.severity === 'error');
}
