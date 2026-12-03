# 0004 — Measure text from font metrics; layout takes sizes

- Status: Accepted
- Date: 2026-12-02

## Context

Auto-layout needs each box's size before it can place anything, and a box's size depends on its
text: font, size, accents (`¿Dentro de 30 días?`) and, for class boxes, every attribute and method
line. The course PDF's own class diagram clips names ("Pedidc"), so getting sizes right is a
requirement, not polish. The same sizes must come out in the browser (studio), in Node (CLI, MCP
server, CI) and in PNG exports, and output must be deterministic.

## Decision

- **`packages/render` measures.** It knows the theme (fonts, padding, shapes), so it owns box
  geometry: `measureDocument(doc, theme)` returns sizes, and `elementGeometry` returns where the text
  goes inside each box. The renderer draws from the same geometry, so what was measured is what is
  drawn.
- **Text is measured from a width table**, not a browser or canvas. A script reads the Inter font
  files and writes each character's advance width to `src/fontMetrics.ts` (ASCII, Latin-1 and common
  punctuation). Characters outside the table count as wide, so text never overflows.
- **Inter is the drawing font.** SVGs ask for Inter with similar-or-narrower fallbacks; PNG exports
  embed Inter, so PNGs match the measurements exactly.
- **`packages/layout` takes sizes as input** (`layoutGraph(doc, sizes)`) and knows nothing about
  fonts or shapes. It depends only on `core`.
- **Pinned boxes are applied after ELK.** ELK's layered algorithm can't fix a node at an exact
  position, so the layout runs normally, pinned boxes move to their stored top-left corner, and the
  lines touching them are redrawn as straight lines.

## Alternatives

- **Measure with a browser or canvas** (`getBBox`, `measureText`): exact for the browser at hand,
  but different on every machine, needs a DOM or a native canvas module in Node, and breaks
  determinism.
- **Measure inside `layout`:** the layout would need to know themes and class compartments, which
  belong to the renderer.
- **Character-count estimate** (e.g. 0.6 em per letter): simple, but too wide for "iii" and too
  narrow for "WWW", so boxes either waste space or clip.
- **ELK interactive mode for pins:** uses positions only as hints for ordering, not exact places.

## Consequences

- Same input, same sizes and positions on every machine: snapshot tests are stable.
- Browsers without Inter use a fallback font; text may be slightly narrower than measured (never
  wider for the listed fallbacks), so boxes may have a little extra room.
- Kerning and ligatures are ignored; widths are a few percent generous at worst.
- Adding a script with other characters (Greek, CJK) means extending the character set in the
  script and regenerating the table.
- Lines into a pinned box are straight, not orthogonal, and may cross other boxes.
