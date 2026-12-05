import { describe, expect, it } from 'vitest';
import {
  base64Decode,
  base64Encode,
  pngWithSource,
  sourceFromImage,
  sourceFromPng,
  sourceFromSvg,
  svgWithSource,
  utf8Decode,
  utf8Encode,
} from './embedded.js';

const SPANISH = 'title: ¿Cómo pagar? ¡Añadir al carrito! — 🛒\n';

/** The smallest valid PNG: 1×1 pixel, IHDR + IDAT + IEND. */
const TINY_PNG = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
);

describe('utf8 and base64', () => {
  it('round-trip accents, ¿ ¡ ñ and emoji', () => {
    expect(utf8Decode(utf8Encode(SPANISH))).toBe(SPANISH);
    expect(utf8Encode('ñ')).toEqual(Uint8Array.from([0xc3, 0xb1]));
    for (const text of ['', 'a', 'ab', 'abc', SPANISH]) {
      expect(utf8Decode(base64Decode(base64Encode(utf8Encode(text))))).toBe(text);
    }
    // Same output as the platform's base64, so other tools can read it.
    expect(base64Encode(utf8Encode(SPANISH))).toBe(Buffer.from(SPANISH).toString('base64'));
  });
});

describe('SVG with source', () => {
  it('stores the YAML in a metadata element and reads it back exactly', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect/></svg>';
    const withSource = svgWithSource(svg, SPANISH);
    expect(withSource).toMatch(/^<svg [^>]*>\n<metadata id="ds-source"/);
    expect(withSource).not.toContain('¿');
    expect(sourceFromSvg(withSource)).toBe(SPANISH);
    expect(sourceFromImage(utf8Encode(withSource))).toBe(SPANISH);
    expect(sourceFromSvg(svg)).toBeNull();
  });
});

describe('PNG with source', () => {
  it('adds an iTXt chunk before the end, keeping the image valid', () => {
    const png = pngWithSource(TINY_PNG, SPANISH);
    expect(png.length).toBeGreaterThan(TINY_PNG.length);
    // Still starts like the original and still ends with the IEND chunk.
    expect([...png.subarray(0, 33)]).toEqual([...TINY_PNG.subarray(0, 33)]);
    expect([...png.subarray(-12)]).toEqual([...TINY_PNG.subarray(-12)]);
    expect(sourceFromPng(png)).toBe(SPANISH);
    expect(sourceFromImage(png)).toBe(SPANISH);
    expect(sourceFromPng(TINY_PNG)).toBeNull();
    expect(() => pngWithSource(utf8Encode('<svg/>'), 'x')).toThrow('Not a PNG');
  });
});
