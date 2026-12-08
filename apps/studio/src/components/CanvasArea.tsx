import type { ReactNode } from 'react';
import { useStudio } from '../store.js';
import { NewDiagramButton } from './NewDiagram.js';

/** Shows what to do when nothing is open, and the canvas otherwise. */
export function CanvasArea({ children }: { children: ReactNode }) {
  const backend = useStudio((s) => s.backend);
  const hasDoc = useStudio((s) => s.doc !== null);
  const failed = useStudio((s) => s.loadFailure !== null);

  if (!backend) {
    return (
      <div className="empty">
        <p>
          Open a folder with <code>*.diagram.yaml</code> files, open single files, or start from the
          examples.
        </p>
        <p>
          Or start a new project:{' '}
          <NewDiagramButton className="primary">New diagram…</NewDiagramButton> blank, or copied
          from one of the examples.
        </p>
      </div>
    );
  }
  if (failed) {
    return (
      <div className="empty">
        This file has errors, listed under Problems. Fix them in the source.
      </div>
    );
  }
  if (!hasDoc) return <div className="empty">Pick a diagram from the list.</div>;
  return <>{children}</>;
}
