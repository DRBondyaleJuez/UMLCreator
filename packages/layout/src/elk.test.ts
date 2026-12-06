import { afterEach, describe, expect, it, vi } from 'vitest';

describe('elk', () => {
  afterEach(() => {
    delete (globalThis as { self?: unknown }).self;
    vi.resetModules();
  });

  it('lays out where there is `self` but no `document` (Cloudflare Workers, web workers)', async () => {
    vi.resetModules();
    (globalThis as { self?: unknown }).self = globalThis;
    const { elk } = await import('./elk.js');
    const result = await elk().layout({
      id: 'root',
      children: [
        { id: 'a', width: 40, height: 20 },
        { id: 'b', width: 40, height: 20 },
      ],
      edges: [{ id: 'e', sources: ['a'], targets: ['b'] }],
    });
    expect(result.children).toHaveLength(2);
    expect((globalThis as { document?: unknown }).document).toBeUndefined();
  });
});
