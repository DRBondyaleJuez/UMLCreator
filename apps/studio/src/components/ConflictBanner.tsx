import { studioStore, useStudio } from '../store.js';

/** Shown when the open file changed on disk while you had unsaved edits. */
export function ConflictBanner() {
  const conflict = useStudio((s) => s.conflict);
  if (!conflict) return null;
  const { resolveConflict } = studioStore.getState();
  return (
    <div className="conflict-banner" role="alert">
      <span>
        <strong>{conflict.path}</strong> was changed outside the studio while you had unsaved edits.
      </span>
      <button className="primary" onClick={() => resolveConflict('theirs')}>
        Load their version
      </button>
      <button onClick={() => resolveConflict('mine')}>Keep mine</button>
    </div>
  );
}
