/**
 * The viewer's stylesheet: its toolbar, caption and tooltip in both themes, plus the effect
 * classes the steps use (shared with the SVG exports). Self-contained, so it works inside a
 * Shadow DOM as well as in a page of its own.
 */
import { darkTheme, effectsCss, lightTheme, type Theme } from '@diagram/render';

function tokens(theme: Theme): string {
  const c = theme.colors;
  return (
    `--ds-v-bg:${c.background};--ds-v-surface:${c.surface};--ds-v-text:${c.text};` +
    `--ds-v-muted:${c.textMuted};--ds-v-border:${c.border};--ds-v-focus:${theme.status.info};`
  );
}

export function viewerCss(): string {
  return [
    effectsCss(lightTheme),
    `.ds-viewer{${tokens(lightTheme)}position:relative;display:flex;flex-direction:column;` +
      'overflow:hidden;min-height:160px;background:var(--ds-v-bg);color:var(--ds-v-text);' +
      `font-family:${lightTheme.font.family};font-size:13px;outline:none}`,
    `.ds-viewer[data-theme='dark']{${tokens(darkTheme)}}`,
    '.ds-viewer:focus-visible{box-shadow:inset 0 0 0 2px var(--ds-v-focus)}',
    '.ds-viewport{position:relative;flex:1;min-height:0;overflow:hidden;cursor:grab;touch-action:none}',
    '.ds-viewport.ds-dragging{cursor:grabbing}',
    '.ds-stage{position:absolute;left:0;top:0;transform-origin:0 0}',
    '.ds-stage svg{display:block}',
    '.ds-hidden{display:none}',
    '.ds-viewer-bar{display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:6px 8px;' +
      'border-top:1px solid var(--ds-v-border);background:var(--ds-v-surface)}',
    '.ds-viewer-spacer{flex:1}',
    '.ds-viewer-divider{width:1px;align-self:stretch;margin:0 4px;background:var(--ds-v-border)}',
    '.ds-viewer-button{font:inherit;color:inherit;background:var(--ds-v-bg);min-width:28px;' +
      'padding:2px 8px;border:1px solid var(--ds-v-border);border-radius:4px;cursor:pointer}',
    '.ds-viewer-button:disabled{opacity:0.4;cursor:default}',
    '.ds-viewer-button:focus-visible{outline:2px solid var(--ds-v-focus);outline-offset:1px}',
    '.ds-viewer-counter{padding:0 6px;color:var(--ds-v-muted);font-variant-numeric:tabular-nums}',
    '.ds-viewer-caption{position:absolute;left:50%;bottom:52px;transform:translateX(-50%);' +
      'max-width:min(640px,calc(100% - 32px));margin:0;padding:6px 14px;border-radius:6px;' +
      'background:var(--ds-v-text);color:var(--ds-v-bg);font-size:15px;text-align:center;' +
      'pointer-events:none}',
    '.ds-no-controls .ds-viewer-caption{bottom:16px}',
    '.ds-tooltip{position:absolute;z-index:2;max-width:280px;padding:6px 10px;border-radius:6px;' +
      'background:var(--ds-v-surface);border:1px solid var(--ds-v-border);' +
      'box-shadow:0 4px 12px rgb(0 0 0 / 0.15);pointer-events:none}',
    '.ds-tooltip strong{margin-right:6px}',
    '.ds-tooltip-kind{color:var(--ds-v-muted)}',
    '.ds-tooltip p{margin:4px 0 0}',
    '.ds-viewer [hidden]{display:none}',
    // Shown instead of the viewer while loading, or when a file can't be shown.
    `.ds-viewer-loading,.ds-viewer-error{${tokens(lightTheme)}box-sizing:border-box;height:100%;` +
      'display:flex;flex-direction:column;justify-content:center;align-items:center;gap:4px;' +
      `padding:16px;text-align:center;font-family:${lightTheme.font.family};font-size:14px;` +
      'background:var(--ds-v-surface);color:var(--ds-v-muted)}',
    '.ds-viewer-error{color:var(--ds-v-text)}',
    '.ds-viewer-error p{margin:0;max-width:60ch}',
    '.ds-viewer-error-fix{color:var(--ds-v-muted)}',
    '@media (prefers-color-scheme: dark){.ds-viewer-loading,.ds-viewer-error' +
      `{${tokens(darkTheme)}}}`,
  ].join('\n');
}
