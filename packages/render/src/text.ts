/**
 * Text measurement without a browser: adds up each character's width from Inter's metrics.
 * The layout uses these widths to size boxes, so labels like "¿Dentro de 30 días?" always fit.
 */
import { INTER_WIDTHS } from './fontMetrics.js';

export type FontWeight = 'regular' | 'bold';

export interface TextStyle {
  size: number;
  weight?: FontWeight;
}

/** Width in thousandths of an em for characters the table lacks: wide, so text never clips. */
function fallbackWidth(code: number): number {
  // CJK, emoji and other wide scripts are about one em; anything else, a wide Latin letter.
  return code >= 0x2e80 ? 1000 : 720;
}

/** Width of one line of text in pixels. */
export function measureText(text: string, style: TextStyle): number {
  const table = INTER_WIDTHS[style.weight ?? 'regular'];
  let total = 0;
  for (const ch of text.normalize('NFC')) {
    const code = ch.codePointAt(0)!;
    total += table[code] ?? fallbackWidth(code);
  }
  return (total * style.size) / 1000;
}

/** Width of the widest line among several. */
export function measureLines(lines: readonly string[], style: TextStyle): number {
  return lines.reduce((max, line) => Math.max(max, measureText(line, style)), 0);
}
