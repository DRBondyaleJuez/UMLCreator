/**
 * What only sequence diagrams draw, from the sequence layout: lifelines, activation bars, fragment
 * boxes (with their `alt` / `loop` tab, guard and `else` dividers) and the participants repeated
 * at the bottom. The SVG renderer and the studio canvas both use this, so they match.
 */
import type { DiagramDocument } from '@diagram/core';
import type { LayoutResult } from '@diagram/layout';
import { renderElementSvg } from './renderSvg.js';
import { escapeXml, num, textSvg } from './svg.js';
import { measureText } from './text.js';
import type { Theme } from './theme.js';

export interface SequenceSvg {
  /** Drawn under the messages: fragments, lifelines, activation bars. */
  back: string;
  /** Drawn over everything: the footer boxes. */
  front: string;
}

export function renderSequenceExtras(
  doc: DiagramDocument,
  layout: LayoutResult,
  theme: Theme,
): SequenceSvg {
  const seq = layout.sequence;
  if (!seq) return { back: '', front: '' };
  const { colors, stroke, font } = theme;
  const back: string[] = [];

  for (const fragment of seq.fragments) {
    const size = font.size.sm;
    const tabText = fragment.kind;
    const tabWidth = Math.ceil(measureText(tabText, { size, weight: 'bold' }) + 20);
    const tabHeight = Math.ceil(size * font.lineHeight + 6);
    const { x, y, width, height } = fragment;
    const parts = [
      `<rect class="ds-fragment-frame" x="${num(x)}" y="${num(y)}" width="${num(width)}" height="${num(height)}" ` +
        `fill="none" stroke="${colors.border}" stroke-width="${num(stroke.regular)}"/>`,
      // The operator in a tab with a cut corner, as UML draws it.
      `<path class="ds-fragment-tab" d="M${num(x)},${num(y)} H${num(x + tabWidth)} V${num(y + tabHeight - 6)} ` +
        `L${num(x + tabWidth - 6)},${num(y + tabHeight)} H${num(x)} Z" fill="${colors.surface}" ` +
        `stroke="${colors.border}" stroke-width="${num(stroke.regular)}"/>`,
      textSvg(tabText, {
        x: x + 8,
        y: y + tabHeight / 2 + size * 0.35,
        size,
        weight: font.weight.bold,
        fill: colors.text,
        className: 'ds-text',
      }),
    ];
    if (fragment.label) {
      parts.push(
        textSvg(fragment.label, {
          x: x + tabWidth + 8,
          y: y + tabHeight / 2 + size * 0.35,
          size,
          fill: colors.textMuted,
          className: 'ds-muted',
        }),
      );
    }
    for (const section of fragment.sections) {
      parts.push(
        `<line class="ds-fragment-divider" x1="${num(x)}" y1="${num(section.y)}" x2="${num(x + width)}" ` +
          `y2="${num(section.y)}" stroke="${colors.border}" stroke-width="${num(stroke.regular)}" stroke-dasharray="6 4"/>`,
      );
      if (section.label) {
        parts.push(
          textSvg(section.label, {
            x: x + 8,
            y: section.y + size + 4,
            size,
            fill: colors.textMuted,
            className: 'ds-muted',
          }),
        );
      }
    }
    back.push(
      `<g class="ds-fragment" data-id="${escapeXml(fragment.id)}" data-kind="${fragment.kind}">\n${parts.join('\n')}\n</g>`,
    );
  }

  for (const lifeline of seq.lifelines) {
    back.push(
      `<line class="ds-lifeline ds-line" data-for="${escapeXml(lifeline.id)}" x1="${num(lifeline.x)}" ` +
        `y1="${num(lifeline.top)}" x2="${num(lifeline.x)}" y2="${num(lifeline.bottom)}" stroke="${colors.line}" ` +
        `stroke-width="${num(stroke.thin)}" stroke-dasharray="5 5"/>`,
    );
  }
  for (const bar of seq.activations) {
    back.push(
      `<rect class="ds-activation" data-for="${escapeXml(bar.participant)}" x="${num(bar.x)}" y="${num(bar.y)}" ` +
        `width="${num(bar.width)}" height="${num(bar.height)}" fill="${colors.surface}" stroke="${colors.line}" ` +
        `stroke-width="${num(stroke.thin)}"/>`,
    );
  }

  const front = doc.elements.flatMap((element) => {
    const rect = seq.footers[element.id];
    if (!rect) return [];
    // The same box as the header; it is marked as a footer so ids stay unique in the SVG.
    return [
      renderElementSvg(doc.type, element, rect, theme)
        .replace('class="ds-element ', 'class="ds-element ds-footer ')
        .replace(
          `data-id="${escapeXml(element.id)}"`,
          `data-footer-for="${escapeXml(element.id)}"`,
        ),
    ];
  });

  return { back: back.join('\n'), front: front.join('\n') };
}
