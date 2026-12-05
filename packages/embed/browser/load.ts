/**
 * Loading a diagram for the embeddable viewers: from an address (the web component's `src`, the
 * /embed and /view pages' `?src=`) or from text, with errors a reader can act on.
 */
import { readDiagram, type DiagramDocument } from '@diagram/core';
import { viewerData, type ViewerDataOptions } from '../src/html.js';
import type { ViewerData, ViewerHandle, ViewerOptions } from '../src/viewerData.js';
import { mountViewer } from './viewer.js';

/** Bigger files are refused: no real diagram comes close, and it keeps a bad link cheap. */
export const MAX_SOURCE_BYTES = 2_000_000;

export class LoadError extends Error {
  constructor(
    message: string,
    readonly fix?: string,
  ) {
    super(message);
    this.name = 'LoadError';
  }
}

/** A GitHub page for a file (…/blob/…) becomes the file itself on raw.githubusercontent.com. */
export function rawUrl(url: URL): URL {
  if (url.hostname !== 'github.com') return url;
  const match = /^\/([^/]+)\/([^/]+)\/blob\/(.+)$/.exec(url.pathname);
  return match
    ? new URL(`https://raw.githubusercontent.com/${match[1]}/${match[2]}/${match[3]}`)
    : url;
}

/**
 * The address to download: relative addresses resolve against `base`. Only https is fetched from
 * other sites, so a page served over https never loads a diagram in the clear.
 */
export function resolveSource(src: string, base: string): URL {
  let url: URL;
  try {
    url = rawUrl(new URL(src.trim(), base));
  } catch {
    throw new LoadError(
      `'${src}' is not a web address.`,
      'Use the https:// address of a .diagram.yaml file.',
    );
  }
  const sameSite = url.origin === new URL(base).origin;
  if (url.protocol !== 'https:' && !sameSite) {
    throw new LoadError(
      `Only https:// addresses are loaded, and '${url.href}' is not one.`,
      'Use the https:// address of the file, e.g. its raw GitHub URL.',
    );
  }
  return url;
}

/** The document in `text`, or a LoadError naming the first problem. */
export function parseDiagram(text: string): DiagramDocument {
  const result = readDiagram(text);
  const errors = result.issues.filter((issue) => issue.severity === 'error');
  if (result.doc && errors.length === 0) return result.doc;
  const first = errors[0];
  const more = errors.length > 1 ? ` (and ${errors.length - 1} more problems)` : '';
  throw new LoadError(
    `This is not a valid diagram file: ${first ? first.message : 'it could not be read'}${more}`,
    first?.fix ?? 'Open it in Diagram Studio or run `dstudio validate` to see every problem.',
  );
}

export interface LoadedDiagram {
  doc: DiagramDocument;
  text: string;
  fileName: string;
  url?: URL;
}

export async function loadDiagram(
  src: string,
  base: string,
  fetchFile: typeof fetch = fetch,
): Promise<LoadedDiagram> {
  const url = resolveSource(src, base);
  let response: Response;
  try {
    response = await fetchFile(url.href);
  } catch {
    throw new LoadError(
      `Could not download ${url.href}.`,
      'Check the address, and that its server lets other sites read it (raw GitHub URLs do).',
    );
  }
  if (!response.ok) {
    throw new LoadError(
      `Could not download ${url.href}: the server answered ${response.status}.`,
      response.status === 404
        ? 'Check the address; private repositories cannot be read.'
        : undefined,
    );
  }
  const text = await response.text();
  if (text.length > MAX_SOURCE_BYTES) {
    throw new LoadError(`${url.href} is too big to be a diagram file (over 2 MB).`);
  }
  const fileName = decodeURIComponent(url.pathname.split('/').pop() || 'diagram.diagram.yaml');
  return { doc: parseDiagram(text), text, fileName, url };
}

/** YAML written inside an indented HTML block: drop the indentation every line shares. */
export function dedent(text: string): string {
  const lines = text
    .replace(/^\s*\n/, '')
    .replace(/\s+$/, '')
    .split('\n');
  const indents = lines
    .filter((line) => line.trim())
    .map((line) => /^[ \t]*/.exec(line)![0].length);
  const cut = Math.min(...indents, Infinity);
  return `${lines.map((line) => line.slice(Number.isFinite(cut) ? cut : 0)).join('\n')}\n`;
}

export interface ShownDiagram {
  viewer: ViewerHandle;
  data: ViewerData;
  doc: DiagramDocument;
}

/** Renders `loaded` in the browser and mounts the viewer on `root`. */
export async function showDiagram(
  root: HTMLElement,
  loaded: LoadedDiagram,
  options: ViewerOptions & Pick<ViewerDataOptions, 'theme' | 'view'> = {},
): Promise<ShownDiagram> {
  const { theme, view, ...viewerOptions } = options;
  const data = await viewerData(loaded.doc, {
    source: loaded.text,
    fileName: loaded.fileName,
    ...(theme ? { theme } : {}),
    ...(view ? { view } : {}),
  });
  root.className = '';
  const viewer = mountViewer(root, data, viewerOptions);
  return { viewer, data, doc: loaded.doc };
}

/** Replaces `root`'s content with a readable error box. */
export function showError(root: HTMLElement, error: unknown) {
  const doc = root.ownerDocument;
  const box = doc.createElement('div');
  box.className = 'ds-viewer-error';
  box.setAttribute('role', 'alert');
  const title = doc.createElement('strong');
  title.textContent = 'This diagram cannot be shown';
  const message = doc.createElement('p');
  message.textContent = error instanceof Error ? error.message : String(error);
  box.append(title, message);
  if (error instanceof LoadError && error.fix) {
    const fix = doc.createElement('p');
    fix.className = 'ds-viewer-error-fix';
    fix.textContent = error.fix;
    box.append(fix);
  }
  root.className = '';
  root.replaceChildren(box);
}

/** A quiet placeholder while the file downloads and the layout runs. */
export function showLoading(root: HTMLElement) {
  const note = root.ownerDocument.createElement('div');
  note.className = 'ds-viewer-loading';
  note.textContent = 'Loading diagram…';
  root.className = '';
  root.replaceChildren(note);
}
