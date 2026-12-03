/**
 * The automatic legend: one row per element kind and relation kind that the diagram actually
 * uses, drawn with the same shapes and line ends as the diagram itself.
 */
import { DIAGRAM_TYPES, type DiagramDocument, type DiagramType } from '@diagram/core';
import { markerAttributes, num, shapeSvg, textSvg } from './svg.js';
import { measureText } from './text.js';
import type { Theme } from './theme.js';
import { elementVisual, relationVisual } from './visual.js';

export interface LegendEntry {
  group: 'element' | 'relation';
  kind: string;
  label: string;
}

/** Kinds used in the document, elements first, each group in the order its type defines. */
export function legendEntries(doc: DiagramDocument): LegendEntry[] {
  const info = DIAGRAM_TYPES[doc.type];
  const usedElements = new Set<string>(doc.elements.map((e) => e.kind));
  const usedRelations = new Set<string>(doc.relations.map((r) => r.kind));
  return [
    ...info.elementKinds
      .filter((kind) => usedElements.has(kind))
      .map((kind) => ({
        group: 'element' as const,
        kind,
        label: elementVisual(doc.type, kind).label,
      })),
    ...info.relationKinds
      .filter((kind) => usedRelations.has(kind))
      .map((kind) => ({
        group: 'relation' as const,
        kind,
        label: relationVisual(doc.type, kind).label,
      })),
  ];
}

export interface LegendSvg {
  /** A `<g>` element, positioned at the requested origin. Empty when there is nothing to list. */
  svg: string;
  width: number;
  height: number;
}

export const LEGEND_TITLE = 'Legend';

// Legend geometry, derived from theme spacing so it scales with the tokens.
function metrics(theme: Theme) {
  return {
    padding: theme.space.md,
    rowHeight: theme.space.xl,
    sampleWidth: 36,
    sampleHeight: 18,
    gap: theme.space.sm,
    titleSize: theme.font.size.sm,
    labelSize: theme.font.size.sm,
  };
}

/** Width and height the legend will take, without drawing it. */
export function measureLegend(
  entries: readonly LegendEntry[],
  theme: Theme,
): { width: number; height: number } {
  if (entries.length === 0) return { width: 0, height: 0 };
  const m = metrics(theme);
  const labelWidth = Math.max(
    measureText(LEGEND_TITLE, { size: m.titleSize, weight: 'bold' }) - m.sampleWidth - m.gap,
    ...entries.map((e) => measureText(e.label, { size: m.labelSize })),
  );
  return {
    width: Math.ceil(m.padding * 2 + m.sampleWidth + m.gap + labelWidth),
    height: Math.ceil(
      m.padding * 2 + m.titleSize * theme.font.lineHeight + entries.length * m.rowHeight,
    ),
  };
}

/** Draws the legend panel for `type` with its top-left corner at (`x`, `y`). */
export function renderLegend(
  type: DiagramType,
  entries: readonly LegendEntry[],
  theme: Theme,
  x = 0,
  y = 0,
): LegendSvg {
  const { width, height } = measureLegend(entries, theme);
  if (entries.length === 0) return { svg: '', width, height };
  const m = metrics(theme);
  const { colors } = theme;
  const parts: string[] = [
    `<rect class="ds-panel" x="0" y="0" width="${width}" height="${height}" rx="${theme.radius.md}" ` +
      `fill="${colors.surface}" stroke="${colors.border}" stroke-width="${theme.stroke.thin}"/>`,
    textSvg(LEGEND_TITLE, {
      x: m.padding,
      y: m.padding + m.titleSize,
      size: m.titleSize,
      weight: theme.font.weight.bold,
      fill: colors.text,
      className: 'ds-text',
    }),
  ];

  const firstRowTop = m.padding + m.titleSize * theme.font.lineHeight;
  entries.forEach((entry, i) => {
    const mid = firstRowTop + i * m.rowHeight + m.rowHeight / 2;
    const sampleX = m.padding;
    if (entry.group === 'element') {
      const visual = elementVisual(type, entry.kind);
      const family = theme.categorical[visual.color]!;
      const box = {
        x: sampleX + 3,
        y: mid - m.sampleHeight / 2,
        width: 30,
        height: m.sampleHeight,
      };
      const shape = shapeSvg(visual.shape, box, {
        fill: family.fill,
        stroke: family.stroke,
        strokeWidth: theme.stroke.regular,
        dashed: visual.dashedBorder,
        radius: theme.radius.sm,
        className: 'ds-shape',
      });
      const separator =
        visual.shape === 'class-box'
          ? `<line class="ds-separator" x1="${num(box.x)}" y1="${num(box.y + 7)}" x2="${num(box.x + box.width)}" ` +
            `y2="${num(box.y + 7)}" stroke="${family.stroke}" stroke-width="${theme.stroke.thin}"/>`
          : '';
      parts.push(
        `<g class="ds-cat-${visual.color + 1}">\n${shape}${separator ? `\n${separator}` : ''}\n</g>`,
      );
    } else {
      const visual = relationVisual(type, entry.kind);
      parts.push(
        `<line class="ds-line" x1="${num(sampleX)}" y1="${num(mid)}" x2="${num(sampleX + m.sampleWidth)}" ` +
          `y2="${num(mid)}" stroke="${colors.line}" stroke-width="${theme.stroke.regular}"` +
          `${visual.dashed ? ' stroke-dasharray="6 4"' : ''} ` +
          `${markerAttributes(theme, visual.startMarker, visual.endMarker)}/>`,
      );
    }
    parts.push(
      textSvg(entry.label, {
        x: sampleX + m.sampleWidth + m.gap,
        y: mid + m.labelSize * 0.35,
        size: m.labelSize,
        fill: colors.text,
        className: 'ds-text',
      }),
    );
  });

  return {
    svg: `<g class="ds-legend" transform="translate(${num(x)} ${num(y)})">\n${parts.join('\n')}\n</g>`,
    width,
    height,
  };
}
