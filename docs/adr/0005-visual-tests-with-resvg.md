# 0005 — Visual tests with resvg instead of a browser

- Status: Accepted
- Date: 2026-12-02

## Context

Task 2.5 asks for snapshot tests that catch visual regressions, "plus a Playwright test that
rasterises them and compares images". Playwright drives a real browser, which means downloading
Chromium (about 150 MB) on every machine and in CI, and makes image tests depend on the browser
version and the fonts installed on the machine.

The PNG export (task 2.4) already rasterises SVGs with resvg, a Rust SVG renderer packaged for Node,
using the embedded Inter font and no system fonts.

## Decision

- **Text snapshots** of every example's SVG (light and dark), compared line by line with Vitest's
  `toMatchFileSnapshot`. The renderer writes one SVG element per line, so a diff names exactly
  what changed.
- **Image snapshots** made with resvg (the same code path as `dstudio render --format png`) and
  compared with **pixelmatch**: a pixel counts as changed above a 0.05 colour tolerance, anti-aliased
  edge pixels are skipped, and the test fails when more than 0.1% of pixels change. Failing runs
  leave actual and diff images in `packages/render/.visual-diff/`.
- Playwright is deferred to phase 3, where the studio needs browser tests anyway.

## Alternatives

- **Playwright screenshots now:** shows how browsers draw the SVG, but adds a large download, a
  slower CI and font differences between machines, for output that the SVG text snapshot already
  pins down.
- **Text snapshots only:** precise, but can't show visual problems such as a box covering a label.

## Consequences

- Tests run in about a second, offline, identically on Windows and Linux.
- Images show what resvg draws, which is what PNG exports contain. Browser-specific differences
  (CSS variables, fallback fonts) are not covered until phase 3 adds browser tests.
- `pnpm test:update` updates both kinds of snapshot; CONTRIBUTING.md explains when to use it.
