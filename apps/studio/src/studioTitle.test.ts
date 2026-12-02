import { describe, expect, it } from 'vitest';
import { studioTitle } from './studioTitle.js';

describe('studio', () => {
  it('shows the file-format version from core', () => {
    expect(studioTitle()).toBe('Diagram Studio (format v1)');
  });
});
