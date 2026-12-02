/**
 * The diagram format as JSON Schema, generated from the Zod schema.
 *
 * Editors use it to autocomplete and validate *.diagram.yaml files, and agents read it to learn
 * the format. packages/core/schema/v1.json is this output, committed; a test fails if it's stale.
 */
import { zodToJsonSchema } from 'zod-to-json-schema';
import { DiagramDocumentSchema } from './schema.js';

export function diagramJsonSchema(): Record<string, unknown> {
  const generated = zodToJsonSchema(DiagramDocumentSchema, { target: 'jsonSchema7' }) as Record<
    string,
    unknown
  >;
  const { $schema, ...rest } = generated;
  return {
    $schema,
    title: 'Diagram Studio document',
    description:
      'One diagram, stored as a *.diagram.yaml file. See docs/format.md for every field.',
    ...rest,
  };
}

/** The JSON Schema as file text: 2-space indent, trailing newline. */
export function diagramJsonSchemaText(): string {
  return `${JSON.stringify(diagramJsonSchema(), null, 2)}\n`;
}
