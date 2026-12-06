import { contextIds, stepFromSelection, type DiagramDocument, type Step } from '@diagram/core';
import { useState } from 'react';
import { currentStep, studioStore, useStudio } from '../store.js';

/** What a reader sees for an id: an element's name or a relation's label, else the id. */
function itemName(doc: DiagramDocument, id: string): string {
  const element = doc.elements.find((e) => e.id === id);
  if (element) return element.name;
  const relation = doc.relations.find((r) => r.id === id);
  return relation?.label ? `${relation.label} (${relation.from} → ${relation.to})` : id;
}

function Summary({ doc, step }: { doc: DiagramDocument; step: Step }) {
  const parts: [string, string[] | undefined][] = [
    ['Shows', step.show],
    ['Hides', step.hide],
    ['Highlights', step.highlight],
    ['Flows', step.flow],
    ['Pulses', step.pulse],
  ];
  const present = parts.filter(([, ids]) => ids?.length);
  const path = step.highlightPath;
  if (present.length === 0 && !path) {
    return <div className="step-summary">Changes nothing yet.</div>;
  }
  return (
    <div className="step-summary">
      {present.map(([label, ids]) => (
        <div key={label}>
          <strong>{label}:</strong> {ids!.map((id) => itemName(doc, id)).join(', ')}
        </div>
      ))}
      {path && (
        <div>
          <strong>Traces:</strong> {itemName(doc, path.from)} → {itemName(doc, path.to)}
        </div>
      )}
    </div>
  );
}

/**
 * The storyboard of the open diagram: add a step from the canvas selection, edit its note, set
 * its highlight, reorder by dragging, delete. Every change is a core operation, so it can be
 * undone and is saved to the file like any other edit.
 */
export function StepsEditor() {
  const doc = useStudio((s) => s.doc);
  const selection = useStudio((s) => s.selection);
  const active = useStudio(currentStep);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  if (!doc) return <p className="empty">Nothing open.</p>;
  const steps = doc.steps ?? [];
  const { apply, setStep } = studioStore.getState();

  const addFromSelection = () => {
    // After the step being viewed, or at the end.
    const at = active === null ? steps.length : active + 1;
    const step = stepFromSelection(doc, selection, at - 1);
    if (apply([{ op: 'addStep', step, index: at }])?.ok) setStep(at);
  };

  const drop = (to: number) => {
    if (dragging !== null && dragging !== to) {
      if (apply([{ op: 'moveStep', index: dragging, to }])?.ok) setStep(to);
    }
    setDragging(null);
    setOver(null);
  };

  return (
    <div className="steps-editor">
      <div className="steps-actions">
        <button
          className="primary"
          disabled={selection.length === 0}
          onClick={addFromSelection}
          title={
            selection.length === 0
              ? 'Select elements or relations on the canvas first'
              : 'New step: selected items not on screen yet appear, the others are highlighted'
          }
        >
          Add step from selection
        </button>
      </div>
      {steps.length === 0 ? (
        <p className="hint">
          No steps yet. Steps tell the diagram as a story: select what should appear first on the
          canvas, then click <em>Add step from selection</em>. Repeat for each step.
        </p>
      ) : (
        <ol className="steps-list">
          {steps.map((step, index) => (
            <li
              key={index}
              className={[
                index === active ? 'current' : '',
                index === over && dragging !== null && dragging !== index ? 'drop-target' : '',
              ].join(' ')}
              draggable
              onDragStart={(event) => {
                setDragging(index);
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', String(index));
              }}
              onDragOver={(event) => {
                if (dragging === null) return;
                event.preventDefault();
                setOver(index);
              }}
              onDragLeave={() => setOver((current) => (current === index ? null : current))}
              onDrop={(event) => {
                event.preventDefault();
                drop(index);
              }}
              onDragEnd={() => {
                setDragging(null);
                setOver(null);
              }}
            >
              <div className="step-head">
                <span className="drag-handle" title="Drag to reorder" aria-hidden="true">
                  ⋮⋮
                </span>
                <button
                  className="step-title"
                  aria-current={index === active}
                  onClick={() => setStep(index === active ? null : index)}
                  title={index === active ? 'Show the whole diagram' : 'View this step'}
                >
                  Step {index + 1}
                </button>
                <span className="spacer" />
                <button
                  disabled={selection.length === 0}
                  title="Highlight the selected items in this step (others dim)"
                  onClick={() =>
                    apply([{ op: 'updateStep', index, changes: { highlight: selection } }])
                  }
                >
                  Highlight selection
                </button>
                {step.highlight?.length ? (
                  <button
                    title="Stop highlighting in this step"
                    onClick={() =>
                      apply([{ op: 'updateStep', index, changes: { highlight: null } }])
                    }
                  >
                    Clear
                  </button>
                ) : null}
                <button
                  className="danger"
                  aria-label={`Delete step ${index + 1}`}
                  title="Delete this step"
                  onClick={() => apply([{ op: 'removeStep', index }])}
                >
                  ×
                </button>
              </div>
              <Summary doc={doc} step={step} />
              <textarea
                key={step.note ?? ''}
                rows={2}
                placeholder="Caption shown with this step"
                aria-label={`Note for step ${index + 1}`}
                defaultValue={step.note ?? ''}
                onBlur={(event) => {
                  const note = event.target.value.trim();
                  if (note !== (step.note ?? '')) {
                    apply([{ op: 'updateStep', index, changes: { note: note || null } }]);
                  }
                }}
              />
            </li>
          ))}
        </ol>
      )}
      <ContextNote doc={doc} />
    </div>
  );
}

/**
 * Items no step shows are context: visible in every step. While a story is being recorded that
 * is most of the diagram, so say so, and offer to reveal them all in a final step.
 */
function ContextNote({ doc }: { doc: DiagramDocument }) {
  const steps = doc.steps ?? [];
  if (steps.length === 0) return null;
  // Relations appear with their ends, so only elements need a step of their own.
  const elements = new Set(doc.elements.map((e) => e.id));
  const context = contextIds(doc).filter((id) => elements.has(id));
  if (context.length === 0) return null;
  const { apply, setStep } = studioStore.getState();
  return (
    <div className="steps-context">
      <p className="hint">
        {context.length === 1 ? '1 element is' : `${context.length} elements are`} in no step, so{' '}
        {context.length === 1 ? 'it is' : 'they are'} visible in every step:{' '}
        {context
          .slice(0, 6)
          .map((id) => itemName(doc, id))
          .join(', ')}
        {context.length > 6 ? '…' : ''}
      </p>
      <button
        onClick={() => {
          if (apply([{ op: 'addStep', step: { show: context } }])?.ok) setStep(steps.length);
        }}
      >
        Show them in a final step
      </button>
    </div>
  );
}
