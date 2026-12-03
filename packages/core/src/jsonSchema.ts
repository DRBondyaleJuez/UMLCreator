/**
 * The diagram format as JSON Schema, generated from the Zod schema.
 *
 * Editors use it to autocomplete and validate *.diagram.yaml files, and agents read it to learn
 * the format. packages/core/schema/v1.json is this output, committed; a test fails if it's stale.
 */
import { zodToJsonSchema } from 'zod-to-json-schema';
import { DIAGRAM_TYPES } from './diagramTypes.js';
import { DiagramDocumentSchema, type DiagramType } from './schema.js';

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

/**
 * The JSON Schema of one diagram type only: smaller and simpler than the full schema, which is
 * what an agent wants when it is about to write a diagram of that type.
 */
export function typeJsonSchema(type: DiagramType): Record<string, unknown> {
  const generated = zodToJsonSchema(DIAGRAM_TYPES[type].documentSchema, {
    target: 'jsonSchema7',
  }) as Record<string, unknown>;
  const { $schema, ...rest } = generated;
  return {
    $schema,
    title: `Diagram Studio ${type} document`,
    description: `${DIAGRAM_TYPES[type].description} See docs/format.md for every field.`,
    ...rest,
  };
}
