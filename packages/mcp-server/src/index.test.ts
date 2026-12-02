import { describe, expect, it } from 'vitest';
import { describePackage } from './index.js';

describe('@diagram/mcp-server', () => {
  it('can import @diagram/core', () => {
    expect(describePackage()).toBe('@diagram/mcp-server (schema v1)');
  });
});
