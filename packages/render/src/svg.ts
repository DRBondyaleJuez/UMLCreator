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
  /** Below 1 lets what is behind show through (containers). */
  fillOpacity?: number;
}

/** How far a parallelogram's top edge is shifted right relative to its bottom edge. */
export function parallelogramSkew(box: Pick<Box, 'width' | 'height'>): number {
  return Math.min(box.height * 0.35, box.width * 0.2);
}

/** Height of a swimlane's name band; matches containerTitleHeight for the default theme. */
export const LANE_HEADER = 36;
/** Height of a package's tab. */
export const FOLDER_TAB = 14;
/** Depth of a deployment node's 3D top and side. */
export const NODE_DEPTH = 10;

/** One SVG element drawing `shape` in `box`. */
export function shapeSvg(shape: Shape, box: Box, paint: ShapePaint): string {
  const { x, y, width: w, height: h } = box;
  const common = [
    paint.className ? `class="${paint.className}"` : '',
    `fill="${paint.fill}"`,
    `stroke="${paint.stroke}"`,
    `stroke-width="${num(paint.strokeWidth)}"`,
    paint.dashed ? 'stroke-dasharray="6 4"' : '',
    paint.fillOpacity !== undefined && paint.fillOpacity < 1
      ? `fill-opacity="${num(paint.fillOpacity)}"`
      : '',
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
    case 'ellipse':
      return `<ellipse cx="${num(x + w / 2)}" cy="${num(y + h / 2)}" rx="${num(w / 2)}" ry="${num(h / 2)}" ${common}/>`;
    case 'actor': {
      // Stick figure centred at the top of the box: head, body, arms, legs.
      const cx = x + w / 2;
      const top = y + 2;
      const line = (x1: number, y1: number, x2: number, y2: number) =>
        `<line x1="${num(x1)}" y1="${num(y1)}" x2="${num(x2)}" y2="${num(y2)}" ${common}/>`;
      return [
        `<circle cx="${num(cx)}" cy="${num(top + 8)}" r="8" ${common}/>`,
        line(cx, top + 16, cx, top + 32),
        line(cx - 14, top + 22, cx + 14, top + 22),
        line(cx, top + 32, cx - 11, top + 46),
        line(cx, top + 32, cx + 11, top + 46),
      ].join('');
    }
    case 'cylinder': {
      // A database: body with an elliptic lid; the lid's front edge drawn over the body.
      const ry = 7;
      const body =
        `<path d="M${num(x)},${num(y + ry)} L${num(x)},${num(y + h - ry)} ` +
        `A${num(w / 2)},${ry} 0 0 0 ${num(x + w)},${num(y + h - ry)} L${num(x + w)},${num(y + ry)} ` +
        `A${num(w / 2)},${ry} 0 0 0 ${num(x)},${num(y + ry)} Z" ${common}/>`;
      const lid = `<ellipse cx="${num(x + w / 2)}" cy="${num(y + ry)}" rx="${num(w / 2)}" ry="${ry}" ${common}/>`;
      return body + lid;
    }
    case 'queue': {
      // A message queue: a cylinder lying on its side.
      const rx = 7;
      const body =
        `<path d="M${num(x + rx)},${num(y)} L${num(x + w - rx)},${num(y)} ` +
        `A${rx},${num(h / 2)} 0 0 1 ${num(x + w - rx)},${num(y + h)} L${num(x + rx)},${num(y + h)} ` +
        `A${rx},${num(h / 2)} 0 0 1 ${num(x + rx)},${num(y)} Z" ${common}/>`;
      const end = `<ellipse cx="${num(x + w - rx)}" cy="${num(y + h / 2)}" rx="${rx}" ry="${num(h / 2)}" ${common}/>`;
      return body + end;
    }
    case 'component': {
      // UML component: a box with the component icon (a small box with two tabs) top-right.
      const ix = x + w - 22;
      const iy = y + 8;
      const tab = (ty: number) =>
        `<rect x="${num(ix - 4)}" y="${num(ty)}" width="8" height="4" ${common}/>`;
      return (
        rect(paint.radius) +
        `<rect x="${num(ix)}" y="${num(iy)}" width="14" height="16" ${common}/>` +
        tab(iy + 3) +
        tab(iy + 9)
      );
    }
    case 'frame':
      return rect(paint.radius * 2);
    case 'rounded':
      // An action or a state: a box with clearly rounded corners.
      return rect(Math.min(12, h / 2));
    case 'lane':
      // A swimlane: a tall column with its name in a band at the top.
      return (
        rect(0) +
        `<line x1="${num(x)}" y1="${num(y + LANE_HEADER)}" x2="${num(x + w)}" y2="${num(y + LANE_HEADER)}" ${common}/>`
      );
    case 'choice':
      return polygon([
        [x + w / 2, y],
        [x + w, y + h / 2],
        [x + w / 2, y + h],
        [x, y + h / 2],
      ]);
    case 'dot': {
      // The start node: a filled circle in the border colour.
      const solid = common.replace(`fill="${paint.fill}"`, `fill="${paint.stroke}"`);
      return `<circle cx="${num(x + w / 2)}" cy="${num(y + h / 2)}" r="${num(Math.min(w, h) / 2)}" ${solid}/>`;
    }
    case 'bullseye': {
      // The end node: a ring around a filled circle.
      const r = Math.min(w, h) / 2;
      const solid = common.replace(`fill="${paint.fill}"`, `fill="${paint.stroke}"`);
      return (
        `<circle cx="${num(x + w / 2)}" cy="${num(y + h / 2)}" r="${num(r)}" ${common}/>` +
        `<circle cx="${num(x + w / 2)}" cy="${num(y + h / 2)}" r="${num(r - 5)}" ${solid}/>`
      );
    }
    case 'folder': {
      // A UML package: a tab on the top left, then the body.
      const tab = Math.min(w * 0.4, 90);
      return (
        `<rect x="${num(x)}" y="${num(y)}" width="${num(tab)}" height="${FOLDER_TAB}" ${common}/>` +
        `<rect x="${num(x)}" y="${num(y + FOLDER_TAB)}" width="${num(w)}" height="${num(h - FOLDER_TAB)}" ${common}/>`
      );
    }
    case 'node3d': {
      // A deployment node: a box seen slightly from above and the right.
      const d = NODE_DEPTH;
      return (
        `<polygon points="${num(x)},${num(y + d)} ${num(x + d)},${num(y)} ${num(x + w)},${num(y)} ${num(x + w - d)},${num(y + d)}" ${common}/>` +
        `<polygon points="${num(x + w - d)},${num(y + d)} ${num(x + w)},${num(y)} ${num(x + w)},${num(y + h - d)} ${num(x + w - d)},${num(y + h)}" ${common}/>` +
        `<rect x="${num(x)}" y="${num(y + d)}" width="${num(w - d)}" height="${num(h - d)}" ${common}/>`
      );
    }
    case 'gantt':
      return rect(Math.min(6, h / 2));
    case 'band':
      // A timeline section: a full-width band behind its rows.
      return rect(0);
    case 'person': {
      // C4 person: a round head over a rounded body.
      const head = 26;
      return (
        `<rect x="${num(x)}" y="${num(y + head - 6)}" width="${num(w)}" height="${num(h - head + 6)}" rx="16" ${common}/>` +
        `<circle cx="${num(x + w / 2)}" cy="${num(y + 14)}" r="14" ${common}/>`
      );
    }
    case 'document': {
      // An artifact: a page with its top right corner folded.
      const f = 12;
      return (
        polygon([
          [x, y],
          [x + w - f, y],
          [x + w, y + f],
          [x + w, y + h],
          [x, y + h],
        ]) +
        `<path d="M${num(x + w - f)},${num(y)} V${num(y + f)} H${num(x + w)}" fill="none" ${common.replace(/fill="[^"]*"/, '')}/>`
      );
    }
    case 'bar': {
      // Fork and join: a thick bar where flows split or meet.
      const solid = common.replace(`fill="${paint.fill}"`, `fill="${paint.stroke}"`);
      return `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="2" ${solid}/>`;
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
  const shapes: Partial<
    Record<Exclude<Marker, 'none'>, { w: number; h: number; refX: number; body: string }>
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
  // Crow's-foot ends (ER): bars mean "one", a circle "zero", the three-pronged foot "many".
  const open = (d: string) =>
    `<path class="ds-marker-open" d="${d}" fill="none" stroke="${line}" stroke-width="${stroke}"/>`;
  const ring = (cx: number) =>
    `<circle class="ds-marker-hollow" cx="${cx}" cy="7" r="4" fill="${background}" stroke="${line}" stroke-width="${stroke}"/>`;
  const crow = 'M12,7 L24,1 M12,7 L24,7 M12,7 L24,13';
  shapes['er-one'] = { w: 24, h: 14, refX: 24, body: open('M18,1 V13 M13,1 V13') };
  shapes['er-zero-one'] = { w: 24, h: 14, refX: 24, body: open('M18,1 V13') + ring(9) };
  shapes['er-one-many'] = { w: 24, h: 14, refX: 24, body: open(`${crow} M8,1 V13`) };
  shapes['er-zero-many'] = { w: 24, h: 14, refX: 24, body: open(crow) + ring(6) };
  return MARKERS.flatMap((marker) => {
    const { w, h, refX, body } = shapes[marker]!;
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
  underline?: boolean;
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
    options.underline ? 'text-decoration="underline"' : '',
    options.anchor && options.anchor !== 'start' ? `text-anchor="${options.anchor}"` : '',
    `fill="${options.fill}"`,
  ]
    .filter(Boolean)
    .join(' ');
  return `<text ${attrs}>${escapeXml(content)}</text>`;
}
