/** Version of the diagram file format this code reads and writes. */
export const SCHEMA_VERSION = 1;

export function describePackage(): string {
  return `@diagram/core (schema v${SCHEMA_VERSION})`;
}
