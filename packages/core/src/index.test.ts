import { describe, expect, it } from 'vitest';
import { describePackage, SCHEMA_VERSION } from './index.js';

describe('@diagram/core', () => {
  it('reports the schema version', () => {
    expect(SCHEMA_VERSION).toBe(1);
    expect(describePackage()).toBe('@diagram/core (schema v1)');
  });
});
