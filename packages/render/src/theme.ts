/**
 * Design tokens: every colour, size and font the renderer and the studio canvas use.
 *
 * A "design token" is a named design value (`categorical[0].fill`, `space.md`) that code refers
 * to instead of a raw `#dbeafe` or `12`. Both themes share the same names, so switching light ↔ dark
 * changes values only. The same tokens are exposed as CSS custom properties (`--ds-...`) so a web
 * page can restyle a rendered SVG or the studio without touching code.
 */

export const THEME_NAMES = ['light', 'dark'] as const;
export type ThemeName = (typeof THEME_NAMES)[number];

/** Colours for one box family: background fill, border/line colour and text on the fill. */
export interface ColorFamily {
  fill: string;
  stroke: string;
  text: string;
}

export interface ThemeColors {
  /** Page / SVG background. */
  background: string;
  /** Raised surfaces such as the legend panel. */
  surface: string;
  /** Main text (titles, labels on lines). */
  text: string;
  /** Secondary text (descriptions, multiplicities, captions). */
  textMuted: string;
  /** Relation lines and arrowheads. */
  line: string;
  /** Panel borders and compartment separators. */
  border: string;
}

export interface Theme {
  name: ThemeName;
  colors: ThemeColors;
  /** Eight distinguishable colour families; element kinds pick one by index (see visual.ts). */
  categorical: readonly ColorFamily[];
  status: { info: string; success: string; warning: string; danger: string };
  font: {
    family: string;
    size: { xs: number; sm: number; md: number; lg: number; xl: number };
    weight: { regular: number; bold: number };
    /** Line height as a multiple of the font size. */
    lineHeight: number;
  };
  space: { xs: number; sm: number; md: number; lg: number; xl: number };
  radius: { sm: number; md: number };
  stroke: { thin: number; regular: number; thick: number };
}

// Sizes and fonts are the same in both themes; only colours change.
const shared = {
  font: {
    // Inter is measured exactly (fontMetrics.ts) and embedded in PNG exports. The fallbacks have
    // similar or narrower letters, so text still fits when Inter isn't installed.
    family: "Inter, 'Segoe UI', system-ui, -apple-system, Roboto, Helvetica, Arial, sans-serif",
    size: { xs: 11, sm: 12, md: 14, lg: 16, xl: 20 },
    weight: { regular: 400, bold: 600 },
    lineHeight: 1.4,
  },
  space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 },
  radius: { sm: 4, md: 8 },
  stroke: { thin: 1, regular: 1.5, thick: 2 },
} satisfies Pick<Theme, 'font' | 'space' | 'radius' | 'stroke'>;

export const lightTheme: Theme = {
  name: 'light',
  colors: {
    background: '#ffffff',
    surface: '#f8fafc',
    text: '#1e293b',
    textMuted: '#475569',
    line: '#475569',
    border: '#94a3b8',
  },
  categorical: [
    { fill: '#dbeafe', stroke: '#1d4ed8', text: '#1e293b' }, // blue
    { fill: '#dcfce7', stroke: '#15803d', text: '#1e293b' }, // green
    { fill: '#fef3c7', stroke: '#b45309', text: '#1e293b' }, // amber
    { fill: '#ede9fe', stroke: '#6d28d9', text: '#1e293b' }, // violet
    { fill: '#ffe4e6', stroke: '#be123c', text: '#1e293b' }, // rose
    { fill: '#ccfbf1', stroke: '#0f766e', text: '#1e293b' }, // teal
    { fill: '#ffedd5', stroke: '#c2410c', text: '#1e293b' }, // orange
    { fill: '#e2e8f0', stroke: '#475569', text: '#1e293b' }, // slate
  ],
  status: { info: '#1d4ed8', success: '#15803d', warning: '#b45309', danger: '#b91c1c' },
  ...shared,
};

export const darkTheme: Theme = {
  name: 'dark',
  colors: {
    background: '#0f172a',
    surface: '#1e293b',
    text: '#f1f5f9',
    textMuted: '#cbd5e1',
    line: '#94a3b8',
    border: '#64748b',
  },
  categorical: [
    { fill: '#1e3a8a', stroke: '#93c5fd', text: '#f1f5f9' }, // blue
    { fill: '#14532d', stroke: '#86efac', text: '#f1f5f9' }, // green
    { fill: '#78350f', stroke: '#fcd34d', text: '#f1f5f9' }, // amber
    { fill: '#4c1d95', stroke: '#c4b5fd', text: '#f1f5f9' }, // violet
    { fill: '#881337', stroke: '#fda4af', text: '#f1f5f9' }, // rose
    { fill: '#134e4a', stroke: '#5eead4', text: '#f1f5f9' }, // teal
    { fill: '#7c2d12', stroke: '#fdba74', text: '#f1f5f9' }, // orange
    { fill: '#334155', stroke: '#cbd5e1', text: '#f1f5f9' }, // slate
  ],
  status: { info: '#60a5fa', success: '#4ade80', warning: '#fbbf24', danger: '#f87171' },
  ...shared,
};

export const THEMES: Readonly<Record<ThemeName, Theme>> = { light: lightTheme, dark: darkTheme };

/**
 * The theme for a name from a file's `style.theme` or a `--theme` flag. `default` and unknown
 * names fall back to light, so an old file never fails to render.
 */
export function getTheme(name: string | undefined): Theme {
  return name === 'dark' ? darkTheme : lightTheme;
}

/** CSS custom property names and values for a theme, e.g. `--ds-color-text: #1e293b`. */
export function themeCssVariables(theme: Theme): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [key, value] of Object.entries(theme.colors)) vars[`--ds-color-${kebab(key)}`] = value;
  theme.categorical.forEach((family, i) => {
    vars[`--ds-cat-${i + 1}-fill`] = family.fill;
    vars[`--ds-cat-${i + 1}-stroke`] = family.stroke;
    vars[`--ds-cat-${i + 1}-text`] = family.text;
  });
  for (const [key, value] of Object.entries(theme.status)) vars[`--ds-status-${key}`] = value;
  vars['--ds-font-family'] = theme.font.family;
  for (const [key, value] of Object.entries(theme.font.size))
    vars[`--ds-font-size-${key}`] = `${value}px`;
  for (const [key, value] of Object.entries(theme.space)) vars[`--ds-space-${key}`] = `${value}px`;
  for (const [key, value] of Object.entries(theme.radius))
    vars[`--ds-radius-${key}`] = `${value}px`;
  for (const [key, value] of Object.entries(theme.stroke))
    vars[`--ds-stroke-${key}`] = `${value}px`;
  return vars;
}

/**
 * A stylesheet declaring the tokens for web pages (the studio, HTML exports): light by default,
 * dark when the operating system prefers it or when an ancestor has `data-theme="dark"`.
 */
export function themeCss(selector = ':root'): string {
  const block = (sel: string, theme: Theme) =>
    `${sel} {\n${Object.entries(themeCssVariables(theme))
      .map(([name, value]) => `  ${name}: ${value};`)
      .join('\n')}\n}`;
  return [
    block(selector, lightTheme),
    `@media (prefers-color-scheme: dark) {\n${block(`${selector}:not([data-theme='light'])`, darkTheme)}\n}`,
    block(`${selector}[data-theme='dark']`, darkTheme),
    '',
  ].join('\n');
}

function kebab(name: string): string {
  return name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}
