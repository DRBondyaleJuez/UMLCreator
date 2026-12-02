import { describe, expect, it } from 'vitest';
import { describePackage } from './index.js';

describe('@diagram/embed', () => {
  it('can import @diagram/core', () => {
    expect(describePackage()).toBe('@diagram/embed (schema v1)');
  });
});
