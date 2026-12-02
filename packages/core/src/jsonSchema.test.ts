import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { diagramJsonSchema, diagramJsonSchemaText } from './jsonSchema.js';
import { readDiagram } from './yaml.js';

const schemaFile = new URL('../schema/v1.json', import.meta.url);
const examplesDir = new URL('../../../examples/', import.meta.url);

describe('JSON Schema', () => {
  it('committed schema/v1.json is up to date (run `pnpm schema` if this fails)', () => {
    expect(readFileSync(schemaFile, 'utf8')).toBe(diagramJsonSchemaText());
  });

  it('describes both diagram types and their kinds', () => {
    const text = JSON.stringify(diagramJsonSchema());
    for (const word of [
      'flowchart',
      'class',
      'decision',
      'composition',
      'multiplicity',
      'pinned',
    ]) {
      expect(text).toContain(`"${word}"`);
    }
  });
});

describe('examples/', () => {
  const files = readdirSync(examplesDir).filter((f) => f.endsWith('.diagram.yaml'));

  it.each(files)('%s points at the schema and has no issues', (file) => {
    const result = readDiagram(readFileSync(new URL(file, examplesDir), 'utf8'));
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.doc?.$schema).toBe('../packages/core/schema/v1.json');
  });

  it('has the PDF returns flowchart and class diagram', () => {
    expect(files).toEqual(
      expect.arrayContaining([
        'flowchart-devolucion.diagram.yaml',
        'class-tienda-pedidos.diagram.yaml',
      ]),
    );
  });
});
