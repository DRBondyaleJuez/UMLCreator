/**
 * What a layout adds besides boxes and lines, drawn the same way in exports and on the canvas:
 * sequence lifelines and fragments, the timeline's calendar and names, the mind map's branches.
 */
import type { DiagramDocument, DiagramElement } from '@diagram/core';
import type { LayoutResult } from '@diagram/layout';
import { renderSequenceExtras, type SequenceSvg } from './sequenceSvg.js';
import { escapeXml, num, textSvg } from './svg.js';
import type { Theme } from './theme.js';

export type LayoutExtrasSvg = SequenceSvg;

export function renderLayoutExtras(
  doc: DiagramDocument,
  layout: LayoutResult,
  theme: Theme,
): LayoutExtrasSvg {
  if (layout.sequence) return renderSequenceExtras(doc, layout, theme);
  if (layout.timeline) return renderTimelineExtras(doc, layout, theme);
  if (layout.mindmap) return renderMindmapExtras(layout, theme);
  return { back: '', front: '' };
}

function renderTimelineExtras(
  doc: DiagramDocument,
  layout: LayoutResult,
  theme: Theme,
): LayoutExtrasSvg {
  const tl = layout.timeline!;
  const { colors, stroke, font } = theme;
  const byId = new Map((doc.elements as DiagramElement[]).map((e) => [e.id, e]));
  const back: string[] = [];
  // The calendar: an axis with dated ticks and faint grid lines down through the rows.
  back.push(
    `<line class="ds-timeline-axis ds-line" x1="${num(tl.axis.x0)}" y1="${num(tl.axis.y)}" x2="${num(tl.axis.x1)}" ` +
      `y2="${num(tl.axis.y)}" stroke="${colors.line}" stroke-width="${num(stroke.regular)}"/>`,
  );
  for (const tick of tl.ticks) {
    back.push(
      `<line class="ds-timeline-grid" x1="${num(tick.x)}" y1="${num(tl.axis.y)}" x2="${num(tick.x)}" y2="${num(tl.bottom)}" ` +
        `stroke="${colors.border}" stroke-width="${num(stroke.thin)}" stroke-dasharray="2 4"/>`,
      textSvg(tick.label, {
        x: tick.x,
        y: tl.axis.y - 8,
        size: font.size.xs,
        fill: colors.textMuted,
        anchor: 'middle',
        className: 'ds-muted',
      }),
    );
  }
  // Names in the left column; sections write their own title on their band.
  for (const row of tl.rows) {
    if (row.kind === 'section') continue;
    const element = byId.get(row.id);
    if (!element) continue;
    back.push(
      textSvg(element.name, {
        x: 8,
        y: row.y + row.height / 2 + font.size.sm * 0.35,
        size: font.size.sm,
        fill: colors.text,
        className: 'ds-text ds-timeline-label',
        ...(row.kind === 'milestone' ? { weight: font.weight.bold } : {}),
      }),
    );
  }
  // Progress: the done part of each bar, darker.
  const front: string[] = [];
  for (const element of doc.elements as (DiagramElement & { progress?: number })[]) {
    const bar = layout.nodes[element.id];
    if (!bar || element.kind !== 'task' || !element.progress) continue;
    const width = (bar.width * Math.min(element.progress, 100)) / 100;
    front.push(
      `<rect class="ds-progress" data-for="${escapeXml(element.id)}" x="${num(bar.x)}" y="${num(bar.y + bar.height - 5)}" ` +
        `width="${num(width)}" height="5" rx="2" fill="${theme.categorical[0]!.stroke}"/>`,
    );
  }
  return { back: back.join('\n'), front: front.join('\n') };
}

function renderMindmapExtras(layout: LayoutResult, theme: Theme): LayoutExtrasSvg {
  const back = layout.mindmap!.branches.map(({ from, to, points: [a, b], depth }) => {
    // A smooth S-curve that leaves and arrives horizontally; thinner further from the centre.
    const dx = (b.x - a.x) / 2;
    const width = Math.max(1.25, 3.5 - depth * 0.75);
    return (
      `<path class="ds-branch ds-line" data-from="${escapeXml(from)}" data-to="${escapeXml(to)}" ` +
      `d="M${num(a.x)},${num(a.y)} C${num(a.x + dx)},${num(a.y)} ${num(b.x - dx)},${num(b.y)} ${num(b.x)},${num(b.y)}" ` +
      `fill="none" stroke="${theme.colors.line}" stroke-width="${num(width)}" stroke-linecap="round"/>`
    );
  });
  return { back: back.join('\n'), front: '' };
}
