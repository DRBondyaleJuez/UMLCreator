import { describe, expect, it } from 'vitest';
import { dedent, LoadError, loadDiagram, parseDiagram, rawUrl, resolveSource } from './load.js';

const YAML = `version: 1
id: hola
type: flowchart
title: Hola
elements:
  - id: inicio
    kind: start
    name: Inicio
relations: []
`;

const respond = (status: number, body = '') =>
  (async () => new Response(body, { status })) as unknown as typeof fetch;

describe('resolveSource', () => {
  it('turns a GitHub file page into its raw file', () => {
    expect(rawUrl(new URL('https://github.com/ana/docs/blob/main/a/b.diagram.yaml')).href).toBe(
      'https://raw.githubusercontent.com/ana/docs/main/a/b.diagram.yaml',
    );
  });

  it('accepts https anywhere and anything on the same site', () => {
    const base = 'http://localhost:5174/embed/';
    expect(resolveSource('https://x.org/a.diagram.yaml', base).href).toBe(
      'https://x.org/a.diagram.yaml',
    );
    expect(resolveSource('../examples/a.diagram.yaml', base).href).toBe(
      'http://localhost:5174/examples/a.diagram.yaml',
    );
  });

  it('refuses plain http from other sites and other schemes', () => {
    expect(() => resolveSource('http://x.org/a.yaml', 'https://site.dev/')).toThrow(LoadError);
    expect(() => resolveSource('javascript:alert(1)', 'https://site.dev/')).toThrow(
      'Only https://',
    );
    expect(() => resolveSource('http://[', 'https://site.dev/')).toThrow('not a web address');
  });
});

describe('loadDiagram', () => {
  it('downloads and reads a file, named after its address', async () => {
    const loaded = await loadDiagram(
      'https://x.org/d/hola.diagram.yaml',
      'https://site.dev/',
      respond(200, YAML),
    );
    expect(loaded).toMatchObject({ fileName: 'hola.diagram.yaml', text: YAML });
    expect(loaded.doc.title).toBe('Hola');
  });

  it('explains missing files and files that are not diagrams', async () => {
    await expect(
      loadDiagram('https://x.org/no.diagram.yaml', 'https://site.dev/', respond(404)),
    ).rejects.toThrow('the server answered 404');
    await expect(
      loadDiagram('https://x.org/a.yaml', 'https://site.dev/', respond(200, 'id: [')),
    ).rejects.toThrow('This is not a valid diagram file');
    const failing = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    await expect(loadDiagram('https://x.org/a.yaml', 'https://site.dev/', failing)).rejects.toThrow(
      'Could not download',
    );
  });
});

describe('dedent and parseDiagram', () => {
  it('reads YAML indented inside HTML', () => {
    const indented = `\n        ${YAML.trimEnd().split('\n').join('\n        ')}\n      `;
    expect(dedent(indented)).toBe(YAML);
    expect(parseDiagram(dedent(indented)).id).toBe('hola');
  });

  it('names the first problem and its fix', () => {
    try {
      parseDiagram(YAML.replace('kind: start', 'kind: rocket'));
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(LoadError);
      expect((error as LoadError).fix).toBeTruthy();
    }
  });
});
