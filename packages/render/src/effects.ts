/**
 * Animation effects as CSS classes and keyframes, shared by the studio canvas and SVG exports so
 * an animation looks the same in both, and exported SVGs animate without JavaScript (GitHub and
 * most image viewers run CSS animations inside an SVG, never scripts).
 *
 * - `ds-flow`: dashes move along a relation's line (`ds-flow-backward`, `ds-flow-slow`/`-fast`).
 * - `ds-pulse`: a line or a box border gently swells and settles.
 * - `ds-step-dim` / `ds-step-highlight`: how an item looks behind or inside a step's highlight.
 */
import { stepLook, type DiagramRelation, type FlowEffect, type StepState } from '@diagram/core';
import type { Theme } from './theme.js';

const FLOW_SPEED = { slow: '2s', normal: '1s', fast: '0.5s' } as const;

/** The class names for a flow effect, e.g. `ds-flow ds-flow-backward ds-flow-fast`. */
function flowClasses(flow: FlowEffect): string[] {
  return [
    'ds-flow',
    ...(flow.direction === 'backward' ? ['ds-flow-backward'] : []),
    ...(flow.speed === 'normal' ? [] : [`ds-flow-${flow.speed}`]),
  ];
}

/** Classes from a relation's own `animate` field: on in every view, step or not. */
export function relationAnimateClasses(relation: DiagramRelation): string[] {
  const animate = relation.animate;
  if (!animate) return [];
  return [
    ...(animate.flow || animate.speed
      ? flowClasses({ direction: animate.flow ?? 'forward', speed: animate.speed ?? 'normal' })
      : []),
    ...(animate.pulse ? ['ds-pulse'] : []),
  ];
}

/** Classes a step adds to an item: its flow, pulse and highlight look (hidden items aren't drawn). */
export function stepClasses(id: string, step: StepState | null | undefined): string[] {
  if (!step) return [];
  const look = stepLook(id, step);
  const flow = step.flowing.get(id);
  return [
    ...(flow ? flowClasses(flow) : []),
    ...(step.pulsing.has(id) ? ['ds-pulse'] : []),
    ...(look === 'dim' || look === 'highlight' ? [`ds-step-${look}`] : []),
  ];
}

/** True when a document animates in some view: worth adding the effect styles to its SVG. */
export function hasEffects(
  relations: readonly DiagramRelation[],
  step?: StepState | null,
): boolean {
  return (
    relations.some((r) => relationAnimateClasses(r).length > 0) ||
    (!!step && (step.flowing.size > 0 || step.pulsing.size > 0 || step.highlighted.size > 0))
  );
}

/**
 * The effect rules. Speeds and directions are custom properties combined into one `animation`,
 * so a line can flow and pulse at once. Colours are literal (from the theme) so tools that skip
 * CSS variables still show the highlight.
 */
export function effectsCss(theme: Theme): string {
  const highlight = theme.status.info;
  return [
    '@keyframes ds-flow{to{stroke-dashoffset:-20}}',
    '@keyframes ds-pulse{50%{stroke-width:4px}}',
    `.ds-flow{--ds-flow-speed:${FLOW_SPEED.normal};--ds-flow-dir:normal;` +
      '--ds-anim-flow:ds-flow var(--ds-flow-speed) linear infinite var(--ds-flow-dir)}',
    `.ds-flow-slow{--ds-flow-speed:${FLOW_SPEED.slow}}`,
    `.ds-flow-fast{--ds-flow-speed:${FLOW_SPEED.fast}}`,
    '.ds-flow-backward{--ds-flow-dir:reverse}',
    '.ds-pulse{--ds-anim-pulse:ds-pulse 1.6s ease-in-out infinite}',
    '.ds-flow .ds-line:not([stroke-dasharray]){stroke-dasharray:6 4}',
    '.ds-flow .ds-line,.ds-pulse .ds-line,.ds-pulse .ds-shape' +
      '{animation:var(--ds-anim-flow,none),var(--ds-anim-pulse,none)}',
    '.ds-step-dim{opacity:0.3}',
    `.ds-step-highlight .ds-line{stroke:${highlight};stroke-width:3px}`,
    `.ds-step-highlight .ds-shape{stroke:${highlight};stroke-width:2.5px}`,
    // People who ask their system for less motion still see which lines matter, without movement.
    '@media (prefers-reduced-motion: reduce){.ds-flow .ds-line,.ds-pulse .ds-line,.ds-pulse .ds-shape{animation:none}}',
  ].join('\n');
}
