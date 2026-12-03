/**
 * Visual regression tests: lock in how every example looks.
 *
 * 1. SVG snapshots: each example is rendered (light and dark) and compared as text with
 *    __snapshots__/examples/<name>-<theme>.svg. A change shows up as a readable diff of the
 *    exact attribute that moved, e.g. `fill="#dbeafe"` → `fill="#bfdbfe"`.
 * 2. Image snapshots: the same SVG is rasterised with resvg and compared pixel by pixel with the
 *    committed PNG, with a small tolerance for anti-aliasing differences between machines. This
 *    catches what a text diff can't show, like a box drawn on top of a label.
 *
 * To accept a change on purpose: `pnpm test:update` (see CONTRIBUTING.md).
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type * as ResvgModule from '@resvg/resvg-js';
import { readDiagram } from '@diagram/core';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { renderDiagram } from './renderSvg.js';
import { THEME_NAMES } from './theme.js';

const require = createRequire(import.meta.url);
const { Resvg } = require('@resvg/resvg-js') as typeof ResvgModule;

const examplesDir = new URL('../../../examples/', import.meta.url);
const snapshotDir = new URL('./__snapshots__/examples/', import.meta.url);
/** Where failing runs leave actual and diff images; ignored by git. */
const diffDir = new URL('../.visual-diff/', import.meta.url);

/** Share of pixels allowed to differ before an image counts as changed. */
const MAX_DIFF_RATIO = 0.001;

const fonts = ['Inter_400Regular.ttf', 'Inter_600SemiBold.ttf'].map((file) =>
  require.resolve(`@expo-google-fonts/inter/${file}`),
);

function rasterise(svg: string): Buffer {
  return new Resvg(svg, {
    font: { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: 'Inter' },
  })
    .render()
    .asPng();
}

/** Vitest's update mode: 'all' with `-u`, 'new' locally, 'none' in CI. */
function updateMode(): 'all' | 'new' | 'none' {
  const state = expect.getState().snapshotState as unknown as { _updateSnapshot?: string };
  const mode = state._updateSnapshot;
  return mode === 'all' || mode === 'none' ? mode : 'new';
}

function compareImage(name: string, actualPng: Buffer): void {
  const baselineUrl = new URL(`${name}.png`, snapshotDir);
  const mode = updateMode();
  if (mode === 'all' || (!existsSync(baselineUrl) && mode === 'new')) {
    mkdirSync(snapshotDir, { recursive: true });
    writeFileSync(baselineUrl, actualPng);
    return;
  }
  if (!existsSync(baselineUrl)) {
    throw new Error(
      `No baseline image ${fileURLToPath(baselineUrl)}. Run \`pnpm test:update\` locally and commit it.`,
    );
  }
  const expected = PNG.sync.read(readFileSync(baselineUrl));
  const actual = PNG.sync.read(actualPng);
  if (expected.width !== actual.width || expected.height !== actual.height) {
    saveForInspection(name, actualPng);
    throw new Error(
      `${name}: image size changed from ${expected.width}×${expected.height} to ` +
        `${actual.width}×${actual.height}. Actual image saved in ${fileURLToPath(diffDir)}.`,
    );
  }
  const diff = new PNG({ width: actual.width, height: actual.height });
  const changed = pixelmatch(expected.data, actual.data, diff.data, actual.width, actual.height, {
    // Per-pixel colour tolerance (0–1). Anti-aliased edge pixels are detected and skipped
    // separately, so this can be strict enough to catch a slightly different fill colour.
    threshold: 0.05,
  });
  const ratio = changed / (actual.width * actual.height);
  if (ratio > MAX_DIFF_RATIO) {
    saveForInspection(name, actualPng, PNG.sync.write(diff));
    throw new Error(
      `${name}: ${changed} pixels differ (${(ratio * 100).toFixed(2)}%, limit ` +
        `${MAX_DIFF_RATIO * 100}%). Actual and diff images saved in ${fileURLToPath(diffDir)}.`,
    );
  }
}

function saveForInspection(name: string, actual: Buffer, diff?: Buffer): void {
  mkdirSync(diffDir, { recursive: true });
  writeFileSync(new URL(`${name}.actual.png`, diffDir), actual);
  if (diff) writeFileSync(new URL(`${name}.diff.png`, diffDir), diff);
}

const examples = readdirSync(examplesDir)
  .filter((file) => file.endsWith('.diagram.yaml'))
  .sort();

const cases = examples.flatMap((file) =>
  THEME_NAMES.map((theme) => ({
    file,
    theme,
    name: `${file.replace('.diagram.yaml', '')}-${theme}`,
  })),
);

describe('visual snapshots of examples/', () => {
  it('covers at least the two PDF examples', () => {
    expect(examples.length).toBeGreaterThanOrEqual(2);
  });

  it.each(cases)('$name', async ({ file, theme, name }) => {
    const doc = readDiagram(readFileSync(new URL(file, examplesDir), 'utf8')).doc!;
    const svg = await renderDiagram(doc, { theme });
    await expect(svg).toMatchFileSnapshot(`./__snapshots__/examples/${name}.svg`);
    compareImage(name, rasterise(svg));
  });
});
