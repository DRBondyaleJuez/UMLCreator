/**
 * The SVG renderer: a pure function from a document plus its layout to a standalone SVG string.
 * No DOM, no browser APIs, so it runs the same in Node (CLI, MCP server, CI) and in the browser.
 *
 * Drawing order: background, title, lines, boxes, line labels, legend. Labels go last so no line
 * or box ever covers them. Every element and relation is a `<g data-id="...">`, so tools and
 * animations can find them by the same id as in the file.
 */
import {
  c4View,
  stepStates,
  type DiagramDocument,
  type DiagramElement,
  type DiagramType,
  type Point,
  type StepState,
} from '@diagram/core';
import { layoutDiagram, type LayoutResult, type Rect, type RoutedEdge } from '@diagram/layout';
import {
  elementGeometry,
  labelFontSizes,
  measureDocument,
  type ClassGeometry,
  relationCenterText,
  type ShapeGeometry,
  wrapText,
} from './geometry.js';
import {
  effectsCss,
  hasEffects,
  relationAnimateClasses,
  stepClasses,
  storyboardCss,
} from './effects.js';
import { legendEntries, renderLegend } from './legend.js';
import { renderLayoutExtras } from './extrasSvg.js';
import {
  escapeXml,
  markerAttributes,
  markerDefs,
  num,
  parallelogramSkew,
  shapeSvg,
  svgStyles,
  textSvg,
} from './svg.js';
import { measureText } from './text.js';
import { getTheme, type Theme, type ThemeName } from './theme.js';
import { elementVisual, relationEnds, relationVisual, type Shape } from './visual.js';

export interface RenderOptions {
  /** A theme or its name. Defaults to the file's `style.theme` (light when unset). */
  theme?: Theme | ThemeName;
  /** Draw the legend. Defaults to the file's `style.legend` (off when unset). */
  legend?: boolean;
  /** Draw the title above the diagram. Default true. */
  title?: boolean;
  /** C4 models: the system or container to zoom into; the top level when unset. */
  view?: string;
  /**
   * Draw one step of the storyboard (0-based): items it doesn't show are left out, the rest are
   * dimmed or highlighted, and its flow and pulse effects animate.
   */
  step?: number;
  /**
   * Draw the whole storyboard as one animated SVG: each step is a frame shown for `interval` ms
   * (default 2000), looping, with CSS only. Viewers without animation show the whole diagram.
   */
  animate?: { interval?: number };
}

function resolveTheme(doc: DiagramDocument, option: RenderOptions['theme']): Theme {
  if (typeof option === 'object') return option;
  return getTheme(option ?? doc.style?.theme);
}

/** Renders a document with a layout computed beforehand (see `renderDiagram` for both steps). */
export function renderSvg(
  doc: DiagramDocument,
  layout: LayoutResult,
  options: RenderOptions = {},
): string {
  const theme = resolveTheme(doc, options.theme);
  const { colors, space, font } = theme;
  const margin = space.xl;
  const showTitle = options.title ?? true;
  const titleSize = font.size.xl;
  const titleBlock = showTitle ? Math.ceil(titleSize * font.lineHeight + space.md) : 0;

  const entries = (options.legend ?? doc.style?.legend ?? false) ? legendEntries(doc) : [];
  const content = layout.bounds;
  const legendX = margin + content.width + (content.width > 0 ? space.xl : 0);
  const legend = renderLegend(doc.type, entries, theme, legendX, margin + titleBlock);

  const titleWidth = showTitle ? Math.ceil(measureTitle(doc.title, theme)) : 0;
  const width = Math.ceil(
    Math.max(
      margin * 2 + titleWidth,
      legend.width > 0 ? legendX + legend.width + margin : margin * 2 + content.width,
    ),
  );
  const diagramHeight = margin * 2 + titleBlock + Math.max(content.height, legend.height);
  // Move layout coordinates so the drawing starts below the title, inside the margin.
  const dx = margin - content.x;
  const dy = margin + titleBlock - content.y;

  // An animated storyboard has every step as a frame, with the step's note as a caption below.
  const story = options.animate ? storyStates(doc) : null;
  const captionSize = font.size.lg;
  const captionLineHeight = captionSize * font.lineHeight;
  const captions = (story ?? []).map((state) =>
    state.note ? wrapText(state.note, width - margin * 2, { size: captionSize }) : [],
  );
  const captionLines = Math.max(0, ...captions.map((lines) => lines.length));
  const captionBlock = captionLines > 0 ? Math.ceil(captionLines * captionLineHeight) : 0;
  const height = Math.ceil(diagramHeight + captionBlock);

  const nodesById = layout.nodes;
  const ordered = drawingOrder(doc);
  const isContainer = (element: DiagramElement) => elementVisual(doc.type, element.kind).container;
  const sequence = renderLayoutExtras(doc, layout, theme);

  /** The diagram itself, as one step shows it (everything when `step` is null). */
  const drawDiagram = (step: StepState | null) => {
    /** Leaves out what the step hides; wraps the rest in the step's effect classes. */
    const inStep = (id: string, svg: string) => {
      if (step && !step.visible.has(id)) return '';
      const classes = stepClasses(id, step);
      if (classes.length === 0 || svg === '') return svg;
      // The opacity attribute dims the item even in tools that ignore CSS (resvg, Inkscape).
      const dim = classes.includes('ds-step-dim') ? ' opacity="0.3"' : '';
      return `<g class="${classes.join(' ')}"${dim}>\n${svg}\n</g>`;
    };

    const lines: string[] = [];
    const labels: string[] = [];
    for (const relation of doc.relations) {
      const edge = layout.edges[relation.id];
      if (!edge) continue;
      const drawn = renderRelationSvg(doc, relation, edge, nodesById, theme);
      if (!drawn) continue;
      lines.push(inStep(relation.id, drawn.line));
      labels.push(...drawn.labels.map((label) => inStep(relation.id, label)));
    }

    // Containers first, outermost first, behind the lines; then the lines; then the other boxes.
    const draw = (element: DiagramElement) => {
      const node = nodesById[element.id];
      return node ? inStep(element.id, renderElementSvg(doc.type, element, node, theme)) : '';
    };
    const containers = ordered.filter(isContainer).map(draw);
    const elements = ordered.filter((e) => !isContainer(e)).map(draw);

    return [
      `<g class="ds-diagram" transform="translate(${num(dx)} ${num(dy)})">`,
      `<g class="ds-containers">\n${joined(containers)}\n</g>`,
      sequence.back,
      `<g class="ds-relations">\n${joined(lines)}\n</g>`,
      `<g class="ds-elements">\n${joined(elements)}\n</g>`,
      `<g class="ds-labels">\n${joined(labels)}\n</g>`,
      sequence.front,
      `</g>`,
    ];
  };

  const caption = (lines: string[]) =>
    lines.map((line, i) =>
      textSvg(line, {
        x: width / 2,
        y: diagramHeight - margin / 2 + captionSize + i * captionLineHeight,
        size: captionSize,
        fill: colors.text,
        anchor: 'middle',
        className: 'ds-text ds-caption',
      }),
    );

  let body: string[];
  let effects: string;
  if (story) {
    // Every frame starts hidden (opacity="0"): viewers that skip CSS or animation, or readers who
    // asked for less motion, see the static frame, which is the whole diagram.
    body = [
      `<g class="ds-frame-static">`,
      ...drawDiagram(null),
      `</g>`,
      ...story.flatMap((state, i) => [
        `<g class="ds-frame ds-frame-${i + 1}" opacity="0">`,
        ...drawDiagram(state),
        ...caption(captions[i] ?? []),
        `</g>`,
      ]),
    ];
    effects = `${effectsCss(theme)}\n${storyboardCss(story.length, options.animate?.interval)}`;
  } else {
    const step = options.step === undefined ? null : stepAt(doc, options.step);
    body = drawDiagram(step);
    effects = hasEffects(doc.relations, step) ? effectsCss(theme) : '';
  }

  const description = doc.description ? `<desc>${escapeXml(doc.description)}</desc>` : '';
  const titleText = showTitle
    ? textSvg(doc.title, {
        x: margin,
        y: margin + titleSize,
        size: titleSize,
        weight: font.weight.bold,
        fill: colors.text,
        className: 'ds-text ds-title',
      })
    : '';

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" class="ds-root" width="${width}" height="${height}" ` +
      `viewBox="0 0 ${width} ${height}" font-family="${escapeXml(font.family)}" ` +
      `data-diagram-id="${escapeXml(doc.id)}" data-diagram-type="${doc.type}" data-theme="${theme.name}" ` +
      `role="img" aria-labelledby="ds-title">`,
    `<title id="ds-title">${escapeXml(doc.title)}</title>${description}`,
    svgStyles(theme),
    effects ? `<style>\n${effects}\n</style>` : '',
    `<defs>\n${markerDefs(theme)}\n</defs>`,
    `<rect class="ds-background" width="${width}" height="${height}" fill="${colors.background}"/>`,
    titleText,
    ...body,
    legend.svg,
    `</svg>`,
    '',
  ]
    .filter((part) => part !== '')
    .join('\n');
}

/** Parts left out by a step are empty strings; skip them so the output has no blank lines. */
function joined(parts: string[]): string {
  return parts.filter((part) => part !== '').join('\n');
}

function storyStates(doc: DiagramDocument): StepState[] {
  const states = stepStates(doc);
  if (states.length === 0) {
    throw new Error(`'${doc.id}' has no steps to animate: add a steps list first.`);
  }
  return states;
}

function stepAt(doc: DiagramDocument, index: number) {
  const states = stepStates(doc);
  const state = states[index];
  if (!state) {
    throw new Error(
      `there is no step ${index + 1}: '${doc.id}' has ${states.length} step${states.length === 1 ? '' : 's'}.`,
    );
  }
  return state;
}

/** Measures, lays out and renders in one call. */
export async function renderDiagram(
  doc: DiagramDocument,
  options: RenderOptions = {},
): Promise<string> {
  const theme = resolveTheme(doc, options.theme);
  // A C4 model is drawn one zoom level at a time.
  const shown = doc.type === 'c4' ? c4View(doc, options.view) : doc;
  const layout = await layoutDiagram(shown, measureDocument(shown, theme));
  return renderSvg(shown, layout, { ...options, theme });
}

/** Elements in the order they are drawn: containers by depth first, then everything else. */
export function drawingOrder(doc: DiagramDocument): DiagramElement[] {
  const all: DiagramElement[] = doc.elements;
  const byId = new Map(all.map((el) => [el.id, el]));
  const depth = (el: DiagramElement): number => {
    let d = 0;
    let current = 'parent' in el ? el.parent : undefined;
    const seen = new Set<string>();
    while (current && !seen.has(current)) {
      seen.add(current);
      d++;
      const next = byId.get(current);
      current = next && 'parent' in next ? next.parent : undefined;
    }
    return d;
  };
  const containers = all
    .filter((el) => elementVisual(doc.type, el.kind).container)
    .map((el, i) => ({ el, i, d: depth(el) }))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .map(({ el }) => el);
  const rest = all.filter((el) => !elementVisual(doc.type, el.kind).container);
  return [...containers, ...rest];
}

function measureTitle(title: string, theme: Theme): number {
  return measureText(title, { size: theme.font.size.xl, weight: 'bold' });
}

/**
 * One relation as SVG: its line (with line ends) and its labels, drawn along `edge.points`.
 * The studio canvas uses this too, so lines look the same on screen and in exports.
 */
export function renderRelationSvg(
  doc: DiagramDocument,
  relation: DiagramDocument['relations'][number],
  edge: RoutedEdge,
  nodes: Readonly<Record<string, Rect>>,
  theme: Theme,
): { line: string; labels: string[]; points: Point[] } | null {
  if (edge.points.length < 2) return null;
  const visual = relationVisual(doc.type, relation.kind);
  const ends = relationEnds(doc.type, relation);
  const points = clipToShapes(doc.type, doc, edge, nodes);
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${num(p.x)},${num(p.y)}`).join(' ');
  const classes = ['ds-relation', ...relationAnimateClasses(relation)].join(' ');
  const line =
    `<g class="${classes}" data-id="${escapeXml(relation.id)}" data-kind="${relation.kind}">\n` +
    `<path class="ds-line" d="${d}" fill="none" stroke="${theme.colors.line}" ` +
    `stroke-width="${num(theme.stroke.regular)}"${visual.dashed ? ' stroke-dasharray="6 4"' : ''} ` +
    `${markerAttributes(theme, ends.start, ends.end)}/>\n</g>`;
  return { line, labels: edgeLabels(doc.type, relation, edge, theme), points };
}

/**
 * One element as SVG (shape, text, compartments) inside `node`'s rectangle. The studio canvas
 * draws each node with this, at x = y = 0, so boxes look the same on screen and in exports.
 */
export function renderElementSvg(
  type: DiagramType,
  element: DiagramDocument['elements'][number],
  node: Rect,
  theme: Theme,
): string {
  const visual = elementVisual(type, element.kind);
  const family = theme.categorical[visual.color]!;
  const geometry = elementGeometry(type, element, theme);
  const box = { x: node.x, y: node.y, width: node.width, height: node.height };
  const parts: string[] = [];
  if (element.description) parts.push(`<title>${escapeXml(element.description)}</title>`);
  parts.push(
    shapeSvg(visual.shape, box, {
      fill: family.fill,
      stroke: family.stroke,
      strokeWidth: theme.stroke.regular,
      dashed: visual.dashedBorder,
      radius: theme.radius.sm,
      className: 'ds-shape',
      ...(visual.container ? { fillOpacity: 0.35 } : {}),
    }),
  );

  if (geometry.kind === 'shape') {
    if (geometry.showText) parts.push(...shapeText(geometry, box, family, theme));
  } else {
    parts.push(...classBoxContents(geometry, box, family, theme));
  }

  return (
    `<g class="ds-element ds-cat-${visual.color + 1}" data-id="${escapeXml(element.id)}" ` +
    `data-kind="${element.kind}">\n${parts.join('\n')}\n</g>`
  );
}

/** The «stereotype», name and [technology] lines of a shape, stacked in its text area. */
function shapeText(
  g: ShapeGeometry,
  box: Rect,
  family: Theme['categorical'][number],
  theme: Theme,
): string[] {
  const lh = theme.font.lineHeight;
  const rows = [
    ...g.above.map((line) => ({ ...line, bold: false })),
    ...g.lines.map((text) => ({ text, size: g.fontSize, bold: g.bold, italic: false })),
    ...g.below.map((line) => ({ ...line, bold: false })),
  ];
  const total = rows.reduce((sum, row) => sum + row.size * lh, 0);
  // Containers are laid out larger than measured: their title strip spans the whole width.
  const area =
    g.align === 'top-left' ? { ...g.textBox, width: box.width - 2 * g.textBox.x } : g.textBox;
  let y = box.y + area.y + (area.height - total) / 2;
  const x = g.align === 'top-left' ? box.x + area.x : box.x + area.x + area.width / 2;
  return rows.map((row) => {
    const rowHeight = row.size * lh;
    const text = textSvg(row.text, {
      x,
      y: y + rowHeight / 2 + row.size * 0.35,
      size: row.size,
      fill: family.text,
      anchor: g.align === 'top-left' ? 'start' : 'middle',
      className: 'ds-label',
      ...(row.bold ? { weight: theme.font.weight.bold } : {}),
      ...(row.italic ? { italic: true } : {}),
    });
    y += rowHeight;
    return text;
  });
}

function classBoxContents(
  g: ClassGeometry,
  box: { x: number; y: number; width: number; height: number },
  family: Theme['categorical'][number],
  theme: Theme,
): string[] {
  const parts: string[] = [];
  const cx = box.x + box.width / 2;
  const lh = theme.font.lineHeight;
  let y = box.y + theme.space.sm;
  if (g.stereotype) {
    const size = theme.font.size.sm;
    parts.push(
      textSvg(g.stereotype, {
        x: cx,
        y: y + (size * lh) / 2 + size * 0.35,
        size,
        fill: family.text,
        anchor: 'middle',
        className: 'ds-label',
      }),
    );
    y += size * lh;
  }
  parts.push(
    textSvg(g.name, {
      x: cx,
      y: y + (g.nameSize * lh) / 2 + g.nameSize * 0.35,
      size: g.nameSize,
      weight: theme.font.weight.bold,
      italic: g.italicName,
      underline: g.underlineName,
      fill: family.text,
      anchor: 'middle',
      className: 'ds-label',
    }),
  );
  for (const section of g.sections) {
    const top = box.y + section.top;
    parts.push(
      `<line class="ds-separator" x1="${num(box.x)}" y1="${num(top)}" x2="${num(box.x + box.width)}" ` +
        `y2="${num(top)}" stroke="${family.stroke}" stroke-width="${num(theme.stroke.thin)}"/>`,
    );
    const padTop = (section.height - section.lines.length * g.memberLineHeight) / 2;
    section.lines.forEach((line, i) => {
      parts.push(
        textSvg(line, {
          x: box.x + g.padding,
          y: top + padTop + i * g.memberLineHeight + g.memberLineHeight / 2 + g.memberSize * 0.35,
          size: g.memberSize,
          fill: family.text,
          className: 'ds-label',
        }),
      );
    });
  }
  return parts;
}

function edgeLabels(
  type: DiagramType,
  relation: DiagramDocument['relations'][number],
  edge: RoutedEdge,
  theme: Theme,
): string[] {
  const fonts = labelFontSizes(theme);
  const texts: Record<string, string | undefined> = {
    center: relationCenterText(type, relation),
    tail: 'multiplicity' in relation ? relation.multiplicity?.from : undefined,
    head: 'multiplicity' in relation ? relation.multiplicity?.to : undefined,
  };
  return edge.labels.flatMap((label) => {
    const text = texts[label.position];
    if (!text) return [];
    const size = label.position === 'center' ? fonts.center : fonts.end;
    const isCenter = label.position === 'center';
    return [
      `<g class="ds-edge-label" data-for="${escapeXml(relation.id)}" data-position="${label.position}">\n` +
        // A background patch keeps the label readable if another line passes behind it.
        `<rect class="ds-background" x="${num(label.x)}" y="${num(label.y)}" width="${num(label.width)}" ` +
        `height="${num(label.height)}" rx="${theme.radius.sm}" fill="${theme.colors.background}" fill-opacity="0.9"/>\n` +
        textSvg(text, {
          x: label.x + label.width / 2,
          y: label.y + label.height / 2 + size * 0.35,
          size,
          anchor: 'middle',
          fill: isCenter ? theme.colors.text : theme.colors.textMuted,
          className: isCenter ? 'ds-text' : 'ds-muted',
        }) +
        `\n</g>`,
    ];
  });
}

/** The outline of a shape as a polygon, for clipping lines; null when the box is the outline. */
function outline(shape: Shape, node: Rect): Point[] | null {
  const { x, y, width: w, height: h } = node;
  switch (shape) {
    case 'dot':
    case 'bullseye': {
      const r = Math.min(w, h) / 2;
      return Array.from({ length: 24 }, (_, i) => {
        const a = (Math.PI * 2 * i) / 24;
        return { x: x + w / 2 + r * Math.cos(a), y: y + h / 2 + r * Math.sin(a) };
      });
    }
    case 'diamond':
    case 'choice':
      return [
        { x: x + w / 2, y },
        { x: x + w, y: y + h / 2 },
        { x: x + w / 2, y: y + h },
        { x, y: y + h / 2 },
      ];
    case 'parallelogram': {
      const skew = parallelogramSkew(node);
      return [
        { x: x + skew, y },
        { x: x + w, y },
        { x: x + w - skew, y: y + h },
        { x, y: y + h },
      ];
    }
    case 'ellipse': {
      const points: Point[] = [];
      for (let i = 0; i < 32; i++) {
        const a = (Math.PI * 2 * i) / 32;
        points.push({ x: x + w / 2 + (w / 2) * Math.cos(a), y: y + h / 2 + (h / 2) * Math.sin(a) });
      }
      return points;
    }
    case 'pill': {
      // Straight top and bottom, with each round end approximated by 8 segments.
      const r = h / 2;
      const points: Point[] = [];
      for (let i = 0; i <= 8; i++) {
        const a = -Math.PI / 2 + (Math.PI * i) / 8;
        points.push({ x: x + w - r + r * Math.cos(a), y: y + r + r * Math.sin(a) });
      }
      for (let i = 0; i <= 8; i++) {
        const a = Math.PI / 2 + (Math.PI * i) / 8;
        points.push({ x: x + r + r * Math.cos(a), y: y + r + r * Math.sin(a) });
      }
      return points;
    }
    default:
      return null;
  }
}

/**
 * Layout lines end on the bounding box. For diamonds, parallelograms and pills, extend the last
 * segment until it meets the visible outline, so arrows touch the shape instead of empty space.
 */
function clipToShapes(
  type: DiagramType,
  doc: DiagramDocument,
  edge: RoutedEdge,
  nodes: Readonly<Record<string, Rect>>,
): Point[] {
  const points = edge.points.map((p) => ({ ...p }));
  const kindOf = (id: string) => doc.elements.find((e) => e.id === id)?.kind;
  const clip = (nodeId: string, endIndex: number, prevIndex: number) => {
    const node = nodes[nodeId];
    const kind = kindOf(nodeId);
    if (!node || !kind) return;
    const polygon = outline(elementVisual(type, kind).shape, node);
    if (!polygon) return;
    const hit = rayHit(points[prevIndex]!, points[endIndex]!, polygon);
    if (hit) points[endIndex] = hit;
  };
  clip(edge.from, 0, 1);
  clip(edge.to, points.length - 1, points.length - 2);
  return points;
}

/** First point where the ray from `from` through `through` (and beyond) crosses the polygon. */
function rayHit(from: Point, through: Point, polygon: Point[]): Point | null {
  const dir = { x: through.x - from.x, y: through.y - from.y };
  let best: number | null = null;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    const edge = { x: b.x - a.x, y: b.y - a.y };
    const denom = dir.x * edge.y - dir.y * edge.x;
    if (Math.abs(denom) < 1e-9) continue;
    const t = ((a.x - from.x) * edge.y - (a.y - from.y) * edge.x) / denom;
    const u = ((a.x - from.x) * dir.y - (a.y - from.y) * dir.x) / denom;
    if (t > 1e-6 && u >= -1e-9 && u <= 1 + 1e-9 && (best === null || t < best)) best = t;
  }
  return best === null ? null : { x: from.x + dir.x * best, y: from.y + dir.y * best };
}
