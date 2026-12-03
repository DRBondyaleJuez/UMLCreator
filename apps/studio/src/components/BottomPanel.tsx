import { useState } from 'react';
import { issuesByItem } from '../editing/create.js';
import { studioStore, useStudio } from '../store.js';

type Tab = 'source' | 'problems';

/** Collapsible bottom panel: the file's YAML and the list of problems. */
export function BottomPanel() {
  const [tab, setTab] = useState<Tab>('source');
  const [open, setOpen] = useState(true);
  const issues = useStudio((s) => s.issues);
  // Re-render when the document changes; the text itself comes from the store.
  const text = useStudio((s) => (s.doc || s.loadFailure ? s.text() : ''));

  const choose = (next: Tab) => {
    setTab(next);
    setOpen(true);
  };

  return (
    <section className="panel bottom" aria-label="Bottom panel">
      <div className="bottom-tabs">
        <button aria-pressed={open && tab === 'source'} onClick={() => choose('source')}>
          Source
        </button>
        <button aria-pressed={open && tab === 'problems'} onClick={() => choose('problems')}>
          Problems ({issues.length})
        </button>
        <span style={{ flex: 1 }} />
        <button onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? 'Hide' : 'Show'}
        </button>
      </div>
      {open && (
        <div className="bottom-body">
          {tab === 'source' ? (
            <pre className="source-text">{text}</pre>
          ) : (
            <ul className="problems">
              {issues.length === 0 && <li>No problems.</li>}
              {issues.map((issue, i) => (
                <li
                  key={i}
                  className="clickable"
                  title="Select the item this problem is about"
                  onClick={() => {
                    const { doc, select } = studioStore.getState();
                    if (!doc) return;
                    for (const [id, list] of issuesByItem(doc, [issue]))
                      if (list.length) select([id]);
                  }}
                >
                  <span className={`severity-${issue.severity}`}>{issue.severity}</span>{' '}
                  {issue.line ? `line ${issue.line} · ` : ''}
                  <code>{issue.path}</code>: {issue.message}
                  {issue.fix && <div className="fix">Fix: {issue.fix}</div>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
