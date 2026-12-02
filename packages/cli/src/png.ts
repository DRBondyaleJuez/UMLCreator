/**
 * SVG → PNG with resvg, a fast SVG renderer written in Rust (no browser needed, also in CI).
 * The Inter font files are passed in explicitly and system fonts are ignored, so a PNG looks the
 * same on every machine and text matches the widths the layout measured.
 */
import { createRequire } from 'node:module';
import type * as ResvgModule from '@resvg/resvg-js';

const require = createRequire(import.meta.url);
// resvg-js is a CommonJS package with a native binary; `require` loads it the way it expects.
const { Resvg } = require('@resvg/resvg-js') as typeof ResvgModule;

/** Inter font files (SIL Open Font License), regular and semibold: every Spanish character. */
export function fontFiles(): string[] {
  return ['Inter_400Regular.ttf', 'Inter_600SemiBold.ttf'].map((file) =>
    require.resolve(`@expo-google-fonts/inter/${file}`),
  );
}

export interface PngResult {
  png: Buffer;
  width: number;
  height: number;
}

/** Rasterises an SVG; `scale` 2 gives sharp images on high-density screens. */
export function svgToPng(svg: string, { scale = 2 }: { scale?: number } = {}): PngResult {
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'zoom', value: scale },
    font: { fontFiles: fontFiles(), loadSystemFonts: false, defaultFontFamily: 'Inter' },
  });
  const image = resvg.render();
  return { png: image.asPng(), width: image.width, height: image.height };
}
