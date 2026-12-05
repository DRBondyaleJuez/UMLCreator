import { useEffect, useRef, useState } from 'react';
import { currentStep, studioStore, useStudio } from '../store.js';

/** Keys that move through a presentation, as clickers and slide software use them. */
export const NEXT_KEYS = new Set(['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter']);
export const PREVIOUS_KEYS = new Set(['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace']);

/** One step forward (+1) or back (-1); past either end it stays put. */
export function moveStep(delta: number) {
  const state = studioStore.getState();
  const count = state.doc?.steps?.length ?? 0;
  const step = currentStep(state);
  if (count === 0 || step === null) return;
  state.setStep(Math.max(0, Math.min(count - 1, step + delta)));
}

/** Enters full screen when presenting starts; leaving full screen (Esc) ends the presentation. */
export function useFullscreen(presenting: boolean) {
  const entered = useRef(false);
  useEffect(() => {
    if (!presenting) {
      if (entered.current && document.fullscreenElement) void document.exitFullscreen();
      entered.current = false;
      return;
    }
    // Browsers may refuse (an embedded pane, a policy): the studio still fills its window.
    document.documentElement
      .requestFullscreen?.()
      .then(() => (entered.current = true))
      .catch(() => (entered.current = false));
    const onChange = () => {
      if (!document.fullscreenElement && entered.current) {
        entered.current = false;
        studioStore.getState().setPresenting(false);
      }
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [presenting]);
}

/**
 * What the audience sees on top of the diagram: the step's note as a large caption, where you
 * are, and (for the presenter) how to move on. With the laser on, the cursor becomes a red dot.
 */
export function PresentationOverlay({ laser }: { laser: boolean }) {
  const step = useStudio(currentStep);
  const count = useStudio((s) => s.doc?.steps?.length ?? 0);
  const note = useStudio((s) => (step === null ? undefined : s.doc?.steps?.[step]?.note));
  const title = useStudio((s) => s.doc?.title);
  const [dot, setDot] = useState<{ x: number; y: number } | null>(null);
  const layer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!laser) {
      setDot(null);
      return;
    }
    const onMove = (event: PointerEvent) => {
      const box = layer.current?.getBoundingClientRect();
      if (box) setDot({ x: event.clientX - box.x, y: event.clientY - box.y });
    };
    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, [laser]);

  return (
    <div ref={layer} className={`presentation-layer${laser ? ' laser-on' : ''}`}>
      {step === null && title && <div className="presentation-title">{title}</div>}
      {note && (
        <p className="presentation-caption" key={step} aria-live="polite">
          {note}
        </p>
      )}
      <div className="presentation-hud">
        {count > 0 && step !== null && (
          <span className="presentation-counter">
            {step + 1} / {count}
          </span>
        )}
        <span className="presentation-keys">
          {count > 0 ? '← → or click · ' : ''}L laser · Esc exit
        </span>
        <button
          className="presentation-exit"
          onClick={(event) => {
            event.stopPropagation();
            studioStore.getState().setPresenting(false);
          }}
        >
          Exit
        </button>
      </div>
      {dot && <div className="laser-dot" style={{ left: dot.x, top: dot.y }} aria-hidden="true" />}
    </div>
  );
}
