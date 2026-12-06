/**
 * Builds the site's generated content into public/ (git-ignored), before Vite runs:
 *
 * - public/gallery/: one SVG thumbnail per example, plus gallery.json describing them;
 * - public/docs/: the README and the user docs as HTML pages, with links between them fixed.
 *
 * Run by `pnpm --filter @diagram/site dev` and `build`. Rendering happens here, in Node, so the
 * gallery page shows images instantly instead of laying out 15 diagrams in the browser.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readDiagram } from '@diagram/core';
import { escapeXml, renderDiagram } from '@diagram/render';
import { marked, type Token } from 'marked';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const repo = here('../../../');
const publicDir = here('../public/');

/** The docs published on the site, in menu order. Paths are relative to the repo root. */
export const DOCS = [
  { source: 'README.md', page: 'index.html', title: 'Overview' },
  { source: 'docs/format.md', page: 'format.html', title: 'File format' },
  { source: 'docs/embed.md', page: 'embed.html', title: 'Embedding' },
  { source: 'docs/ci.md', page: 'ci.html', title: 'CI and pull requests' },
  { source: 'docs/mcp.md', page: 'mcp.html', title: 'MCP server' },
  { source: 'docs/remote-mcp.md', page: 'remote-mcp.html', title: 'Remote MCP server' },
] as const;

export interface GalleryEntry {
  file: string;
  title: string;
  type: string;
  description?: string;
  elements: number;
  steps: number;
  thumbnail: string;
}

/** `owner/name` of the GitHub repository, for links to files the site doesn't publish. */
function githubRepository(): string | undefined {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  try {
    const url = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: repo }).toString();
    return /github\.com[/:]([^/]+\/[^/.\s]+)/.exec(url)?.[1];
  } catch {
    return undefined;
  }
}

/**
 * Where a link in `source` should point on the site: another published doc becomes its page,
 * anything else in the repository its page on GitHub. Web links and anchors stay as they are.
 */
export function rewriteLink(href: string, source: string, repository?: string): string {
  if (/^([a-z]+:|#|\/\/)/i.test(href)) return href;
  const [path = '', anchor] = href.split('#');
  const target = posix.normalize(posix.join(posix.dirname(source), path));
  const doc = DOCS.find((d) => d.source === target);
  if (doc) return `${doc.page}${anchor ? `#${anchor}` : ''}`;
  return repository ? `https://github.com/${repository}/blob/main/${target}` : href;
}

function page(title: string, body: string, current: string): string {
  const menu = DOCS.map(
    (doc) =>
      `<a href="${doc.page}"${doc.page === current ? ' aria-current="page"' : ''}>${doc.title}</a>`,
  ).join('\n      ');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeXml(title)} · Diagram Studio</title>
    <link rel="stylesheet" href="site.css" />
  </head>
  <body class="site">
    <header class="site-header">
      <a class="site-name" href="../">Diagram Studio</a>
      <nav><a href="../">Gallery</a> <a href="./">Docs</a></nav>
    </header>
    <div class="docs-layout">
      <nav class="docs-menu" aria-label="Docs">
      ${menu}
      </nav>
      <main class="doc">
${body}
      </main>
    </div>
  </body>
</html>
`;
}

async function buildGallery(): Promise<void> {
  const out = join(publicDir, 'gallery');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const entries: GalleryEntry[] = [];
  const files = readdirSync(join(repo, 'examples')).filter((f) => f.endsWith('.diagram.yaml'));
  for (const file of files.sort()) {
    const doc = readDiagram(readFileSync(join(repo, 'examples', file), 'utf8')).doc;
    if (!doc) throw new Error(`examples/${file} is not a valid diagram.`);
    const thumbnail = file.replace(/\.diagram\.yaml$/, '.svg');
    writeFileSync(join(out, thumbnail), await renderDiagram(doc, { title: false }));
    entries.push({
      file,
      title: doc.title,
      type: doc.type,
      ...(doc.description ? { description: doc.description } : {}),
      elements: doc.elements.length,
      steps: doc.steps?.length ?? 0,
      thumbnail,
    });
  }
  writeFileSync(join(out, 'gallery.json'), `${JSON.stringify(entries, null, 2)}\n`);
  console.log(`Gallery: ${entries.length} examples`);
}

function buildDocs(): void {
  const out = join(publicDir, 'docs');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const repository = githubRepository();
  for (const doc of DOCS) {
    const markdown = readFileSync(join(repo, doc.source), 'utf8');
    const html = marked.parse(markdown, {
      async: false,
      walkTokens: (token: Token) => {
        if (token.type === 'link' || token.type === 'image') {
          token.href = rewriteLink(token.href, doc.source, repository);
        }
      },
    });
    writeFileSync(join(out, doc.page), page(doc.title, html, doc.page));
  }
  copyFileSync(here('../src/site.css'), join(out, 'site.css'));
  console.log(`Docs: ${DOCS.length} pages`);
}

// Run when called as a script (not when a test imports the functions above).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(dirname(publicDir), { recursive: true });
  await buildGallery();
  buildDocs();
}
