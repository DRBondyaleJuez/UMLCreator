import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { devolucionFlowchart, tiendaClassDiagram } from './__fixtures__/documents.js';
import type { DiagramDocument } from './schema.js';
import { normalizeDiagram, readDiagram, writeDiagram } from './yaml.js';

const examplesDir = new URL('../../../examples/', import.meta.url);
const exampleFiles = readdirSync(examplesDir).filter((f) => f.endsWith('.diagram.yaml'));

function mustRead(text: string) {
  const result = readDiagram(text);
  if (!result.ok) throw new Error(JSON.stringify(result.issues, null, 2));
  return result;
}

describe('round-trip over examples/', () => {
  it('finds example files', () => {
    expect(exampleFiles.length).toBeGreaterThanOrEqual(2);
  });

  it.each(exampleFiles)('%s: read then write reproduces the file byte-for-byte', (file) => {
    const text = readFileSync(new URL(file, examplesDir), 'utf8');
    const { doc, leadingComment } = mustRead(text);
    expect(writeDiagram(doc, { leadingComment })).toBe(text);
  });

  it.each(exampleFiles)('%s: uses LF line endings and ends with one newline', (file) => {
    const text = readFileSync(new URL(file, examplesDir), 'utf8');
    expect(text).not.toContain('\r');
    expect(text.endsWith('\n') && !text.endsWith('\n\n')).toBe(true);
  });
});

describe('writeDiagram', () => {
  it('is deterministic regardless of key order in the input', () => {
    const doc = tiendaClassDiagram();
    const shuffled = JSON.parse(
      JSON.stringify(doc, (_k, v: unknown) =>
        v && typeof v === 'object' && !Array.isArray(v)
          ? Object.fromEntries(Object.entries(v).reverse())
          : v,
      ),
    ) as DiagramDocument;
    expect(Object.keys(shuffled)[0]).toBe('steps');
    expect(writeDiagram(shuffled)).toBe(writeDiagram(doc));
  });

  it('writes keys in the documented order', () => {
    const text = writeDiagram(tiendaClassDiagram());
    const topKeys = text.match(/^[a-z$]+(?=:)/gm);
    expect(topKeys).toEqual([
      'version',
      'id',
      'type',
      'title',
      'description',
      'elements',
      'relations',
      'style',
      'layout',
      'steps',
    ]);
  });

  it('keeps Spanish text unescaped and readable', () => {
    const text = writeDiagram(devolucionFlowchart());
    expect(text).toContain('name: ¿Dentro de 30 días?');
    expect(text).toContain('title: Proceso de devolución');
    expect(mustRead(text).doc).toEqual(normalizeDiagram(devolucionFlowchart()));
  });

  it('quotes values YAML 1.1 tools would read as booleans', () => {
    const text = writeDiagram(devolucionFlowchart());
    expect(text).toContain('label: "No"');
    expect(text).toContain('label: Sí');
    const doc = mustRead(text).doc;
    expect(doc.relations.find((r) => r.id === 'f3')?.label).toBe('No');
  });

  it('puts short lists and small maps on one line', () => {
    const text = writeDiagram(tiendaClassDiagram());
    expect(text).toContain('methods: ["+registrarse()", "+actualizarPerfil()"]');
    expect(text).toContain('multiplicity: {from: "1", to: "0..*"}');
    expect(text).toContain('producto: {x: 480, y: 120}');
    expect(text).toContain('  - show: [pedido, cliente-realiza-pedido]');
  });

  it('omits empty optional sections', () => {
    const doc: DiagramDocument = {
      ...devolucionFlowchart(),
      style: {},
      layout: { pinned: {} },
      steps: [],
    };
    const text = writeDiagram(doc);
    expect(text).not.toMatch(/^(style|layout|steps):/m);
    expect(writeDiagram(doc)).toBe(writeDiagram({ ...devolucionFlowchart(), layout: undefined }));
  });

  it('sorts pinned positions by id', () => {
    const doc = tiendaClassDiagram();
    doc.layout = { pinned: { producto: { x: 1, y: 2 }, cliente: { x: 3, y: 4 } } };
    const text = writeDiagram(doc);
    expect(text.indexOf('cliente: {')).toBeLessThan(text.indexOf('producto: {'));
  });

  it('writes the leading comment followed by a blank line', () => {
    const text = writeDiagram(devolucionFlowchart(), { leadingComment: ' Hola\n segunda línea' });
    expect(text.startsWith('# Hola\n# segunda línea\n\nversion: 1\n')).toBe(true);
  });

  it('never folds long text onto several lines', () => {
    const doc = devolucionFlowchart();
    doc.description = 'palabra '.repeat(40).trim();
    expect(writeDiagram(doc)).toContain(`description: ${doc.description}\n`);
  });
});

describe('readDiagram', () => {
  const valid = writeDiagram(devolucionFlowchart());

  it('reads a valid file', () => {
    const result = readDiagram(valid);
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it('ignores a UTF-8 byte order mark', () => {
    expect(readDiagram('﻿' + valid).ok).toBe(true);
  });

  it('keeps a comment written directly above the first key', () => {
    const result = mustRead('# Mi diagrama\n' + valid);
    expect(result.leadingComment).toBe(' Mi diagrama');
    expect(
      writeDiagram(
        result.doc,
        result.leadingComment ? { leadingComment: result.leadingComment } : {},
      ),
    ).toBe('# Mi diagrama\n\n' + valid);
  });

  it('reports YAML syntax errors with a line number', () => {
    const broken = valid.replace('  - id: verificar', '  - id: verificar\n   kind: [unclosed');
    const result = readDiagram(broken);
    expect(result.ok).toBe(false);
    expect(result.issues[0]).toMatchObject({ severity: 'error', code: 'yaml-syntax' });
    expect(result.issues[0]?.line).toBeGreaterThan(1);
  });

  it('reports duplicate keys', () => {
    const result = readDiagram(valid.replace('version: 1\n', 'version: 1\nversion: 1\n'));
    expect(result.ok).toBe(false);
    expect(result.issues[0]?.code).toBe('yaml-syntax');
  });

  it('rejects a file that is not a mapping', () => {
    const result = readDiagram('- just\n- a list\n');
    expect(result.ok).toBe(false);
    expect(result.issues[0]?.code).toBe('not-a-mapping');
  });

  it('reports schema errors with the path and the line of the bad field', () => {
    const bad = valid.replace(
      'kind: decision\n    name: ¿Dentro de 30 días?',
      'kind: diamond\n    name: ¿Dentro de 30 días?',
    );
    const result = readDiagram(bad);
    expect(result.ok).toBe(false);
    const issue = result.issues[0];
    expect(issue).toMatchObject({ code: 'schema', path: 'elements[1].kind' });
    const lines = bad.split('\n');
    expect(lines[(issue?.line ?? 0) - 1]).toContain('kind: diamond');
  });
});
