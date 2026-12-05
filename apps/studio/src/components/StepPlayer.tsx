import { currentStep, studioStore, useStudio } from '../store.js';

/**
 * The bar at the bottom of the canvas that plays a diagram's storyboard: previous/next, where you
 * are, and the step's note as a caption. Hidden when the diagram has no steps.
 */
export function StepPlayer() {
  const count = useStudio((s) => s.doc?.steps?.length ?? 0);
  const step = useStudio(currentStep);
  const note = useStudio((s) => (step === null ? undefined : s.doc?.steps?.[step]?.note));
  const { setStep } = studioStore.getState();
  if (count === 0) return null;

  if (step === null) {
    return (
      <div className="step-player" role="group" aria-label="Steps">
        <button onClick={() => setStep(0)} title="Show the diagram step by step">
          ▶ Play {count} {count === 1 ? 'step' : 'steps'}
        </button>
      </div>
    );
  }

  return (
    <div className="step-player active" role="group" aria-label="Steps">
      <div className="step-controls">
        <button
          onClick={() => setStep(step - 1)}
          disabled={step === 0}
          aria-label="Previous step"
          title="Previous step"
        >
          ◀
        </button>
        <span className="step-counter" aria-live="polite">
          Step {step + 1} of {count}
        </span>
        <button
          onClick={() => setStep(step + 1)}
          disabled={step === count - 1}
          aria-label="Next step"
          title="Next step"
        >
          ▶
        </button>
        <button onClick={() => setStep(null)} title="Stop and show the whole diagram">
          Show all
        </button>
      </div>
      {note && <p className="step-caption">{note}</p>}
    </div>
  );
}
