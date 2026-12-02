import { studioStore, useStudio } from '../store.js';

/** Edits the diagram's own fields. Element and relation forms arrive in task 3.3. */
export function Inspector() {
  const doc = useStudio((s) => s.doc);
  const { apply } = studioStore.getState();

  return (
    <aside className="panel inspector" aria-label="Inspector">
      <h2>Diagram</h2>
      {doc ? (
        <>
          <label className="field">
            <span>Title</span>
            <input
              value={doc.title}
              onChange={(e) => apply([{ op: 'setMeta', changes: { title: e.target.value } }])}
            />
          </label>
          <label className="field">
            <span>Description</span>
            <textarea
              rows={3}
              value={doc.description ?? ''}
              onChange={(e) =>
                apply([{ op: 'setMeta', changes: { description: e.target.value || null } }])
              }
            />
          </label>
          <div className="field">
            <span>Type</span>
            {doc.type} · {doc.elements.length} elements · {doc.relations.length} relations
          </div>
        </>
      ) : (
        <p className="empty">Nothing open.</p>
      )}
    </aside>
  );
}
