import { describe, expect, it } from 'vitest';
import { describePackage } from './index.js';

describe('@diagram/render', () => {
  it('can import @diagram/core', () => {
    expect(describePackage()).toBe('@diagram/render (schema v1)');
  });
});
