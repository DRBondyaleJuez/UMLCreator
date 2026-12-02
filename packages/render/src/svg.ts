/**
 * Small SVG building blocks shared by the legend and the diagram renderer: escaping, number
 * formatting, shapes, arrowhead markers and the inline style block.
 *
 * Every painted element gets both a literal colour attribute (`fill="#dbeafe"`) and a CSS class.
 * The style block maps each class to a theme CSS variable with the same literal as fallback
 * (`fill: var(--ds-cat-1-fill, #dbeafe)`), so the SVG looks right in any viewer, and a web page
 * that defines `--ds-...` variables can restyle an inline SVG.
 */
import type { Theme, ThemeColors } from './theme.js';
import { MARKERS, type Marker, type Shape } from './visual.js';

/** Escapes text for use inside SVG/XML text and attribute values. */
export function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Formats a coordinate with at most two decimals, so output is short and identical everywhere. */
export function num(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ShapePaint {
  fill: string;
  stroke: string;
  strokeWidth: number;
  dashed?: boolean;
  radius: number;
  className?: string;
}

/** How far a parallelogram's top edge is shifted right relative to its bottom edge. */
export function parallelogramSkew(box: Pick<Box, 'width' | 'height'>): number {
  return Math.min(box.height * 0.35, box.width * 0.2);
}

/** One SVG element drawing `shape` in `box`. */
export function shapeSvg(shape: Shape, box: Box, paint: ShapePaint): string {
  const { x, y, width: w, height: h } = box;
  const common = [
    paint.className ? `class="${paint.className}"` : '',
    `fill="${paint.fill}"`,
    `stroke="${paint.stroke}"`,
    `stroke-width="${num(paint.strokeWidth)}"`,
    paint.dashed ? 'stroke-dasharray="6 4"' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const rect = (rx: number) =>
    `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="${num(rx)}" ${common}/>`;
  const polygon = (points: [number, number][]) =>
    `<polygon points="${points.map(([px, py]) => `${num(px)},${num(py)}`).join(' ')}" ${common}/>`;

  switch (shape) {
    case 'pill':
      return rect(h / 2);
    case 'rect':
    case 'class-box':
      return rect(paint.radius);
    case 'diamond':
      return polygon([
        [x + w / 2, y],
        [x + w, y + h / 2],
        [x + w / 2, y + h],
        [x, y + h / 2],
      ]);
    case 'parallelogram': {
      const skew = parallelogramSkew(box);
      return polygon([
        [x + skew, y],
        [x + w, y],
        [x + w - skew, y + h],
        [x, y + h],
      ]);
    }
  }
}

/**
 * The id of a marker in an SVG drawn with `theme`, for the start or end of a line. The theme in
 * the id keeps light and dark SVGs apart when both are inlined in one page.
 */
export function markerId(
  theme: Theme,
  marker: Exclude<Marker, 'none'>,
  end: 'start' | 'end' = 'end',
): string {
  return `ds-${theme.name}-${marker}${end === 'start' ? '-start' : ''}`;
}

/** `marker-start` / `marker-end` attributes for a line. */
export function markerAttributes(theme: Theme, start: Marker, end: Marker): string {
  return [
    start === 'none' ? '' : `marker-start="url(#${markerId(theme, start, 'start')})"`,
    end === 'none' ? '' : `marker-end="url(#${markerId(theme, end)})"`,
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * `<marker>` definitions for every line-end symbol, in two versions. The end version points along
 * the line with its tip at (refX, refY); the start version is mirrored, so at the start of a line
 * its tip touches the `from` element. (SVG 2's `orient="auto-start-reverse"` would do this with
 * one marker, but resvg and older viewers ignore it.)
 */
export function markerDefs(theme: Theme): string {
  const { line, background } = theme.colors;
  const stroke = num(theme.stroke.regular);
  const shapes: Record<
    Exclude<Marker, 'none'>,
    { w: number; h: number; refX: number; body: string }
  > = {
    arrow: {
      w: 10,
      h: 10,
      refX: 10,
      body: `<path class="ds-marker-solid" d="M0,0 L10,5 L0,10 Z" fill="${line}"/>`,
    },
    'open-arrow': {
      w: 11,
      h: 10,
      refX: 10,
      body: `<path class="ds-marker-open" d="M1,1 L10,5 L1,9" fill="none" stroke="${line}" stroke-width="${stroke}"/>`,
    },
    'hollow-triangle': {
      w: 14,
      h: 14,
      refX: 13,
      body: `<path class="ds-marker-hollow" d="M1,1 L13,7 L1,13 Z" fill="${background}" stroke="${line}" stroke-width="${stroke}"/>`,
    },
    'filled-diamond': {
      w: 18,
      h: 12,
      refX: 17,
      body: `<path class="ds-marker-solid" d="M1,6 L9,1 L17,6 L9,11 Z" fill="${line}" stroke="${line}" stroke-width="${stroke}"/>`,
    },
    'hollow-diamond': {
      w: 18,
      h: 12,
      refX: 17,
      body: `<path class="ds-marker-hollow" d="M1,6 L9,1 L17,6 L9,11 Z" fill="${background}" stroke="${line}" stroke-width="${stroke}"/>`,
    },
  };
  return MARKERS.flatMap((marker) => {
    const { w, h, refX, body } = shapes[marker];
    const define = (id: string, x: number, content: string) =>
      `<marker id="${id}" viewBox="0 0 ${w} ${h}" markerWidth="${w}" markerHeight="${h}" ` +
      `refX="${x}" refY="${num(h / 2)}" markerUnits="userSpaceOnUse" orient="auto">${content}</marker>`;
    return [
      define(markerId(theme, marker), refX, body),
      define(
        markerId(theme, marker, 'start'),
        w - refX,
        `<g transform="translate(${w} 0) scale(-1 1)">${body}</g>`,
      ),
    ];
  }).join('\n');
}

/**
 * The `<style>` block: class → `var(--ds-..., literal)`. Same values as the literal attributes,
 * so nothing changes unless the page around an inline SVG defines the variables.
 */
export function svgStyles(theme: Theme): string {
  const color = (key: keyof ThemeColors) =>
    `var(--ds-color-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}, ${theme.colors[key]})`;
  const rules = [
    `.ds-root text{font-family:var(--ds-font-family, ${theme.font.family})}`,
    `.ds-background{fill:${color('background')}}`,
    `.ds-panel{fill:${color('surface')};stroke:${color('border')}}`,
    `.ds-text{fill:${color('text')}}`,
    `.ds-muted{fill:${color('textMuted')}}`,
    `.ds-line{stroke:${color('line')}}`,
    `.ds-marker-solid{fill:${color('line')};stroke:${color('line')}}`,
    `.ds-marker-open{stroke:${color('line')}}`,
    `.ds-marker-hollow{fill:${color('background')};stroke:${color('line')}}`,
    ...theme.categorical.map((family, i) => {
      const n = i + 1;
      return (
        `.ds-cat-${n} .ds-shape{fill:var(--ds-cat-${n}-fill, ${family.fill});stroke:var(--ds-cat-${n}-stroke, ${family.stroke})}\n` +
        `.ds-cat-${n} .ds-separator{stroke:var(--ds-cat-${n}-stroke, ${family.stroke})}\n` +
        `.ds-cat-${n} .ds-label{fill:var(--ds-cat-${n}-text, ${family.text})}`
      );
    }),
  ];
  // Inside @supports so renderers without CSS variables (resvg, librsvg, Inkscape) skip the block
  // and keep the literal colour attributes, instead of painting everything black.
  return `<style>@supports (color: var(--ds-x)) {\n${rules.join('\n')}\n}</style>`;
}

export interface TextOptions {
  x: number;
  y: number;
  size: number;
  fill: string;
  className?: string;
  weight?: number;
  italic?: boolean;
  anchor?: 'start' | 'middle' | 'end';
}

/** One `<text>` line; `y` is the baseline. */
export function textSvg(content: string, options: TextOptions): string {
  const attrs = [
    options.className ? `class="${options.className}"` : '',
    `x="${num(options.x)}"`,
    `y="${num(options.y)}"`,
    `font-size="${num(options.size)}"`,
    options.weight && options.weight !== 400 ? `font-weight="${options.weight}"` : '',
    options.italic ? 'font-style="italic"' : '',
    options.anchor && options.anchor !== 'start' ? `text-anchor="${options.anchor}"` : '',
    `fill="${options.fill}"`,
  ]
    .filter(Boolean)
    .join(' ');
  return `<text ${attrs}>${escapeXml(content)}</text>`;
}
