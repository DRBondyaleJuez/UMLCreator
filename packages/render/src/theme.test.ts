import { describe, expect, it } from 'vitest';
import { contrastRatio, MIN_GRAPHIC_CONTRAST, MIN_TEXT_CONTRAST } from './contrast.js';
import { darkTheme, getTheme, lightTheme, THEMES, themeCss, themeCssVariables } from './theme.js';

describe('contrastRatio', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#ffffff')).toBe(1);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });

  it('rejects colours it cannot read', () => {
    expect(() => contrastRatio('blue', '#ffffff')).toThrow(/#rrggbb/);
  });
});

describe.each(Object.values(THEMES))('$name theme contrast (WCAG AA)', (theme) => {
  const { colors } = theme;

  it('text is readable on the background and on panels', () => {
    for (const surface of [colors.background, colors.surface]) {
      expect(contrastRatio(colors.text, surface)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
      expect(contrastRatio(colors.textMuted, surface)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    }
  });

  it('lines stand out from the background', () => {
    expect(contrastRatio(colors.line, colors.background)).toBeGreaterThanOrEqual(
      MIN_GRAPHIC_CONTRAST,
    );
  });

  it('has 8 categorical families with readable text and visible borders', () => {
    expect(theme.categorical).toHaveLength(8);
    theme.categorical.forEach((family) => {
      expect(contrastRatio(family.text, family.fill)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
      expect(contrastRatio(family.stroke, colors.background)).toBeGreaterThanOrEqual(
        MIN_GRAPHIC_CONTRAST,
      );
    });
  });

  it('status colours are readable as text on the background', () => {
    for (const color of Object.values(theme.status)) {
      expect(contrastRatio(color, colors.background)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    }
  });

  it('categorical fills are all different', () => {
    expect(new Set(theme.categorical.map((f) => f.fill)).size).toBe(8);
  });
});

describe('themes', () => {
  it('share sizes and fonts and differ only in colour', () => {
    expect(darkTheme.font).toEqual(lightTheme.font);
    expect(darkTheme.space).toEqual(lightTheme.space);
    expect(darkTheme.colors.background).not.toBe(lightTheme.colors.background);
  });

  it('getTheme falls back to light for default and unknown names', () => {
    expect(getTheme('dark')).toBe(darkTheme);
    expect(getTheme('default')).toBe(lightTheme);
    expect(getTheme('neón')).toBe(lightTheme);
    expect(getTheme(undefined)).toBe(lightTheme);
  });

  it('exposes every token as a CSS variable', () => {
    const vars = themeCssVariables(lightTheme);
    expect(vars['--ds-color-text-muted']).toBe('#475569');
    expect(vars['--ds-cat-1-fill']).toBe('#dbeafe');
    expect(vars['--ds-cat-8-stroke']).toBe('#475569');
    expect(vars['--ds-status-danger']).toBe('#b91c1c');
    expect(vars['--ds-font-size-md']).toBe('14px');
    expect(vars['--ds-space-sm']).toBe('8px');
    expect(Object.keys(themeCssVariables(darkTheme))).toEqual(Object.keys(vars));
  });

  it('writes a stylesheet with light, system-dark and forced-dark blocks', () => {
    const css = themeCss();
    expect(css).toContain(':root {');
    expect(css).toContain('@media (prefers-color-scheme: dark)');
    expect(css).toContain(":root[data-theme='dark'] {");
    expect(css).toContain('--ds-color-background: #0f172a;');
  });
});
