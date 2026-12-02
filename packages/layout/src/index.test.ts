import { describe, expect, it } from 'vitest';
import { describePackage } from './index.js';

describe('@diagram/layout', () => {
  it('can import @diagram/core', () => {
    expect(describePackage()).toBe('@diagram/layout (schema v1)');
  });
});
