import type { TracedPath } from '@diagram/core';
import { currentStep, studioStore, useStudio } from '../store.js';

/**
 * Shown while a path is traced: which path, and the choice to keep it as a step (so it plays and
 * exports) or to clear it. Tracing itself changes nothing in the file.
 */
export function TraceBar({
  trace,
  path,
}: {
  trace: { from: string; to: string };
  path: TracedPath | null;
}) {
  const doc = useStudio((s) => s.doc);
  const step = useStudio(currentStep);
  if (!doc) return null;
  const name = (id: string) => doc.elements.find((e) => e.id === id)?.name ?? id;
  const { apply, setStep, setTrace } = studioStore.getState();

  const keep = () => {
    const at = step === null ? (doc.steps?.length ?? 0) : step + 1;
    const ok = apply([{ op: 'addStep', step: { highlightPath: trace }, index: at }])?.ok;
    if (!ok) return;
    setTrace(null);
    setStep(at);
  };

  return (
    <div className="trace-bar" role="status">
      {path ? (
        <span>
          Path: {path.elements.map(name).join(' → ')}{' '}
          <span className="hint">
            ({path.relations.length} {path.relations.length === 1 ? 'relation' : 'relations'})
          </span>
        </span>
      ) : (
        <span>
          No chain of relations connects {name(trace.from)} and {name(trace.to)}.
        </span>
      )}
      {path && (
        <button onClick={keep} title="Add a step that highlights this path">
          Add as step
        </button>
      )}
      <button onClick={() => setTrace(null)} title="Stop tracing (Esc)">
        Clear
      </button>
    </div>
  );
}
