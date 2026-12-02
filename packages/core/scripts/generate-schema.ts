// Writes packages/core/schema/v1.json from the Zod schema.
// Run with: pnpm --filter @diagram/core schema   (or: pnpm schema from the repo root)
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { diagramJsonSchemaText } from '../src/jsonSchema.js';
import { SCHEMA_VERSION } from '../src/schema.js';

const outDir = new URL('../schema/', import.meta.url);
mkdirSync(outDir, { recursive: true });
const outFile = new URL(`v${SCHEMA_VERSION}.json`, outDir);
writeFileSync(outFile, diagramJsonSchemaText());
console.log(`Wrote ${fileURLToPath(outFile)}`);
