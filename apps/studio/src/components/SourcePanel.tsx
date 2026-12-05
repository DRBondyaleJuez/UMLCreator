import { useState } from 'react';
import { issuesByItem } from '../editing/create.js';
import { HidePanelButton } from '../layout/PanelControls.js';
import { SourceEditor } from '../source/SourceEditor.js';
import { StepsEditor } from './StepsEditor.js';
import { studioStore, useStudio } from '../store.js';

type Tab = 'source' | 'problems' | 'steps';

/** The panel right of the canvas: the file's YAML, the list of problems and the storyboard. */
export function SourcePanel() {
  const [tab, setTab] = useState<Tab>('source');
  const issues = useStudio((s) => s.issues);
  const hasFile = useStudio((s) => s.doc !== null || s.loadFailure !== null);
  const path = useStudio((s) => s.path);
  const sourceIssues = useStudio((s) => s.sourceIssues);
  const stepCount = useStudio((s) => s.doc?.steps?.length ?? 0);

  return (
    <section className="panel source-panel" aria-label="Source, problems and steps">
      <div className="panel-head source-tabs">
        <button aria-pressed={tab === 'source'} onClick={() => setTab('source')}>
          Source
        </button>
        <button aria-pressed={tab === 'problems'} onClick={() => setTab('problems')}>
          Problems ({issues.length})
        </button>
        <button aria-pressed={tab === 'steps'} onClick={() => setTab('steps')}>
          Steps ({stepCount})
        </button>
        <span className="spacer" />
        <HidePanelButton panel="source" />
      </div>
      {sourceIssues && (
        <div className="source-status" title={sourceIssues.map((i) => i.message).join('\n')}>
          Source has errors: the canvas shows the last valid version.
        </div>
      )}
      <div className="panel-body">
        {tab === 'source' ? (
          hasFile && <SourceEditor key={path ?? ''} />
        ) : tab === 'steps' ? (
          <StepsEditor />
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
    </section>
  );
}
