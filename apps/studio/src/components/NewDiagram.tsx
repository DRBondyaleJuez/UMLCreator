import { AgentError, DIAGRAM_TYPES, listTypes, type DiagramType } from '@diagram/core';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { studioStore, useStudio } from '../store.js';
import {
  buildDiagram,
  fileNameFor,
  normalizeFileName,
  type Start,
} from '../workspace/newDiagram.js';
import { exampleTemplates } from '../workspace/sources.js';

/** A button that opens the "New diagram" dialog. */
export function NewDiagramButton({
  className,
  children = 'New…',
}: {
  className?: string;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className={className}
        title="Start a new diagram, blank or from an example"
        onClick={() => setOpen(true)}
      >
        {children}
      </button>
      {open && <NewDiagramDialog onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * Starts a new diagram: blank (pick a type) or a copy of one of the examples, with its own title.
 * It is added to the open workspace as an unsaved file, or to a new in-browser project.
 */
function NewDiagramDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const types = useMemo(listTypes, []);
  const templates = useMemo(exampleTemplates, []);
  const backend = useStudio((s) => s.backend);
  const autosave = useStudio((s) => s.autosave);
  const [mode, setMode] = useState<'blank' | 'template'>('blank');
  const [type, setType] = useState<DiagramType>('class');
  const [templateIndex, setTemplateIndex] = useState(0);
  const [title, setTitle] = useState('');
  // null: follow the title.
  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // A native <dialog> shown with showModal(): it sits above everything, keeps keyboard focus
  // inside and closes on Escape (the 'close' event).
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal?.();
  }, []);

  const template = templates[templateIndex];
  const defaultTitle = mode === 'template' ? (template?.doc.title ?? '') : '';
  const effectiveTitle = title.trim() || defaultTitle;
  const effectiveName = normalizeFileName(
    fileName ?? (effectiveTitle ? fileNameFor(effectiveTitle) : ''),
  );

  const create = async () => {
    const start: Start =
      mode === 'blank' ? { kind: 'blank', type } : { kind: 'template', doc: template!.doc };
    try {
      if (!effectiveTitle) {
        throw new AgentError('The title is empty.', 'Type one, e.g. "Servicio de pedidos".');
      }
      if (!effectiveName) throw new AgentError('The file name is empty.', 'Type a file name.');
      const doc = buildDiagram(start, effectiveTitle, effectiveName);
      onClose();
      await studioStore.getState().createFile(effectiveName, doc);
    } catch (problem) {
      setError(
        problem instanceof AgentError
          ? `${problem.message} ${problem.fix}`
          : problem instanceof Error
            ? problem.message
            : String(problem),
      );
    }
  };

  return (
    <dialog
      ref={dialog}
      className="new-dialog"
      aria-labelledby="new-dialog-title"
      onClose={onClose}
    >
      <form
        method="dialog"
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <h2 id="new-dialog-title">New diagram</h2>

        <div className="new-mode" role="radiogroup" aria-label="Start from">
          <label>
            <input
              type="radio"
              name="mode"
              checked={mode === 'blank'}
              onChange={() => setMode('blank')}
            />
            Blank
          </label>
          <label>
            <input
              type="radio"
              name="mode"
              checked={mode === 'template'}
              onChange={() => setMode('template')}
            />
            From an example
          </label>
        </div>

        {mode === 'blank' ? (
          <label className="new-field">
            Type
            <select value={type} onChange={(e) => setType(e.target.value as DiagramType)}>
              {types.map((t) => (
                <option key={t.type} value={t.type}>
                  {t.label}
                </option>
              ))}
            </select>
            <span className="hint">{DIAGRAM_TYPES[type].description}</span>
          </label>
        ) : (
          <fieldset className="new-templates">
            <legend>Example to copy</legend>
            {templates.map((t, index) => (
              <label key={t.file} className={index === templateIndex ? 'chosen' : undefined}>
                <input
                  type="radio"
                  name="template"
                  checked={index === templateIndex}
                  onChange={() => setTemplateIndex(index)}
                />
                <span className="template-title">{t.doc.title}</span>
                <span className="hint">
                  {DIAGRAM_TYPES[t.doc.type].label} · {t.doc.elements.length} elements
                  {t.doc.steps?.length ? ` · ${t.doc.steps.length} steps` : ''}
                </span>
              </label>
            ))}
          </fieldset>
        )}

        <label className="new-field">
          Title
          <input
            autoFocus
            value={title}
            placeholder={defaultTitle || 'e.g. Servicio de pedidos'}
            onChange={(e) => {
              setTitle(e.target.value);
              setError(null);
            }}
          />
        </label>
        <label className="new-field">
          File name
          <input
            value={fileName ?? effectiveName}
            placeholder="named after the title"
            onChange={(e) => {
              setFileName(e.target.value);
              setError(null);
            }}
          />
        </label>

        <p className="hint">
          {backend
            ? `Adds it to “${backend.name}”. ${!backend.canWriteInPlace ? 'Save downloads the file.' : autosave ? 'It is saved there right away.' : 'Save writes the file there.'}`
            : 'Starts a new project in this browser. Save downloads the file.'}
        </p>
        {error && (
          <p className="new-error" role="alert">
            {error}
          </p>
        )}

        <div className="new-actions">
          <button type="button" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Create
          </button>
        </div>
      </form>
    </dialog>
  );
}
