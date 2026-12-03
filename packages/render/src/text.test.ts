import { describe, expect, it } from 'vitest';
import { escapeXml, num, shapeSvg } from './svg.js';
import { measureLines, measureText } from './text.js';

describe('measureText', () => {
  it('scales with font size', () => {
    const at14 = measureText('Pedido', { size: 14 });
    expect(at14).toBeGreaterThan(30);
    expect(measureText('Pedido', { size: 28 })).toBeCloseTo(at14 * 2, 5);
  });

  it('measures bold wider than regular', () => {
    expect(measureText('ItemPedido', { size: 14, weight: 'bold' })).toBeGreaterThan(
      measureText('ItemPedido', { size: 14 }),
    );
  });

  it('knows Spanish characters, so accents never fall back to a guess', () => {
    const accented = measureText('¿Dentro de 30 días?', { size: 14 });
    const plain = measureText('?Dentro de 30 dias?', { size: 14 });
    expect(Math.abs(accented - plain)).toBeLessThan(2);
  });

  it('treats composed and decomposed accents the same', () => {
    expect(measureText('días', { size: 14 })).toBe(measureText('días', { size: 14 }));
  });

  it('uses a wide fallback for characters outside the table', () => {
    expect(measureText('図', { size: 10 })).toBe(10);
  });

  it('measures the widest of several lines', () => {
    expect(measureLines(['a', '+calcularTotal()'], { size: 12 })).toBe(
      measureText('+calcularTotal()', { size: 12 }),
    );
    expect(measureLines([], { size: 12 })).toBe(0);
  });
});

describe('svg helpers', () => {
  it('escapes markup characters', () => {
    expect(escapeXml(`List<Item> & "x" 'y'`)).toBe(
      'List&lt;Item&gt; &amp; &quot;x&quot; &apos;y&apos;',
    );
  });

  it('formats numbers short and stable', () => {
    expect(num(1.005)).toBe('1');
    expect(num(2.346)).toBe('2.35');
    expect(num(-0.001)).toBe('0');
    expect(num(10)).toBe('10');
  });

  it('draws each shape', () => {
    const box = { x: 0, y: 0, width: 100, height: 40 };
    const paint = { fill: '#fff', stroke: '#000', strokeWidth: 1.5, radius: 4 };
    expect(shapeSvg('pill', box, paint)).toContain('rx="20"');
    expect(shapeSvg('rect', box, paint)).toContain('rx="4"');
    expect(shapeSvg('diamond', box, paint)).toContain('points="50,0 100,20 50,40 0,20"');
    expect(shapeSvg('parallelogram', box, paint)).toContain('points="14,0 100,0 86,40 0,40"');
    expect(shapeSvg('rect', box, { ...paint, dashed: true })).toContain('stroke-dasharray');
  });
});
