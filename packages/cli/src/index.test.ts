import { describe, expect, it } from 'vitest';
import { describePackage } from './index.js';

describe('@diagram/cli', () => {
  it('can import @diagram/core', () => {
    expect(describePackage()).toBe('@diagram/cli (schema v1)');
  });
});
