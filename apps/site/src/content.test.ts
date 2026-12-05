import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DOCS, rewriteLink } from '../scripts/build-content.js';

describe('rewriteLink', () => {
  it('turns links between published docs into links between pages', () => {
    expect(rewriteLink('docs/embed.md', 'README.md')).toBe('embed.html');
    expect(rewriteLink('embed.md#web-component', 'docs/ci.md')).toBe('embed.html#web-component');
    expect(rewriteLink('../README.md', 'docs/format.md')).toBe('index.html');
  });

  it('sends other repository files to GitHub', () => {
    expect(rewriteLink('docs/roadmap.md', 'README.md', 'user/repo')).toBe(
      'https://github.com/user/repo/blob/main/docs/roadmap.md',
    );
    expect(rewriteLink('../action.yml', 'docs/ci.md', 'user/repo')).toBe(
      'https://github.com/user/repo/blob/main/action.yml',
    );
    expect(rewriteLink('docs/roadmap.md', 'README.md')).toBe('docs/roadmap.md');
  });

  it('leaves web links and anchors alone', () => {
    for (const href of ['https://example.com/a.md', '#usage', 'mailto:a@b.c', '//cdn.example/x']) {
      expect(rewriteLink(href, 'README.md', 'user/repo')).toBe(href);
    }
  });
});

describe('DOCS', () => {
  it('lists files that exist, each with its own page', () => {
    const repo = new URL('../../../', import.meta.url);
    for (const doc of DOCS) expect(readFileSync(new URL(doc.source, repo), 'utf8')).toMatch(/^# /);
    expect(new Set(DOCS.map((d) => d.page)).size).toBe(DOCS.length);
  });
});
