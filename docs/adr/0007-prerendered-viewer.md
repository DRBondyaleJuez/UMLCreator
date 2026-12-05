# 0007 — The read-only viewer shows pre-rendered SVG

- Status: Accepted
- Date: 2026-12-05

## Context

HTML exports (task 7.1) must open from disk with no server and no network, in under 300 KB. Laying
out a diagram needs ELK, about 1.5 MB of JavaScript, plus Zod and the YAML parser. The viewer only
shows a diagram; it never changes it.

## Decision

- **Render ahead of time, view later.** `@diagram/embed`'s `viewerData` renders the SVG in both
  themes and turns every step into "hidden ids" and "effect classes" (the same classes the SVG
  exports use). The viewer only swaps SVGs and toggles classes, so it needs no layout engine.
- **A dependency-free viewer script.** `packages/embed/browser/viewer.ts` (pan and zoom, fit,
  tooltips, step player, theme switch, download) imports types only. `pnpm viewer` strips the types
  with TypeScript and writes the JavaScript as a string to `src/viewerRuntime.generated.ts`, which
  HTML exports inline. A test fails when the generated file is out of date, like the JSON Schema.
- **Browser code lives in `browser/`** with its own tsconfig (DOM types), so `src/` stays free of
  browser APIs and both the CLI and the studio can build pages.

## Alternatives

- **Bundle core, layout and render into the page**: one code path, but about 2 MB per file.
- **A bundler (esbuild, Vite library mode) for the viewer**: needed once the viewer imports code;
  today it adds a tool for one small file.
- **One SVG with CSS variables for both themes**: smaller, but the renderer writes literal colours so
  that tools without CSS (resvg, Inkscape) draw them; two SVGs keep that.

## Consequences

- Exports are 50–70 KB for the examples, and deterministic.
- Editing `browser/viewer.ts` means running `pnpm viewer`; the test says so.
- Pages that load a `.diagram.yaml` at view time (the hosted viewer and the web component, tasks
  7.2 and 7.5) need layout in the browser; they reuse the same viewer on top of SVG rendered there.
