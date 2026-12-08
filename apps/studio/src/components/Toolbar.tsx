import { useRef } from 'react';
import { relayoutOps } from '../editing/arrange.js';
import { CollabStatus } from '../collab/CollabStatus.js';
import { PanelToggles } from '../layout/PanelControls.js';
import { ExportMenu } from './ExportMenu.js';
import { NewDiagramButton } from './NewDiagram.js';
import { studioStore, useStudio, type SaveState } from '../store.js';
import {
  canOpenFolder,
  openExamples,
  openFolder,
  openUploadedFiles,
} from '../workspace/sources.js';

const SAVE_STATE_LABEL: Record<SaveState, string> = {
  saved: 'saved',
  unsaved: 'unsaved changes',
  saving: 'saving…',
  failed: 'not saved!',
};

const SAVE_STATE_HELP: Record<SaveState, string> = {
  saved: 'Everything is saved.',
  unsaved: 'Changes not saved yet.',
  saving: 'Saving now.',
  failed: 'The last save failed; your changes are still here. Try Save again.',
};

async function run(action: () => Promise<void>) {
  try {
    await action();
  } catch (error) {
    // Closing the folder picker is not an error worth reporting.
    if (error instanceof DOMException && error.name === 'AbortError') return;
    studioStore.setState({ message: error instanceof Error ? error.message : String(error) });
  }
}

export function Toolbar() {
  const backend = useStudio((s) => s.backend);
  const path = useStudio((s) => s.path);
  const saveState = useStudio((s) => s.saveState);
  const autosave = useStudio((s) => s.autosave);
  const canUndo = useStudio((s) => s.undoStack.length > 0);
  const canRedo = useStudio((s) => s.redoStack.length > 0);
  const pinnedCount = useStudio((s) => Object.keys(s.doc?.layout?.pinned ?? {}).length);
  const hasDoc = useStudio((s) => s.doc !== null);
  const upload = useRef<HTMLInputElement>(null);
  const { openWorkspace, save, undo, redo, apply, setAutosave } = studioStore.getState();

  return (
    <header className="toolbar">
      <span className="title">Diagram Studio</span>
      <NewDiagramButton />
      {canOpenFolder() && (
        <button onClick={() => run(async () => openWorkspace(await openFolder()))}>
          Open folder…
        </button>
      )}
      <button onClick={() => upload.current?.click()}>Open files…</button>
      <input
        ref={upload}
        type="file"
        accept=".yaml,.yml"
        multiple
        hidden
        onChange={(event) => {
          const files = event.target.files;
          if (files?.length) void run(async () => openWorkspace(await openUploadedFiles(files)));
          event.target.value = '';
        }}
      />
      <button onClick={() => run(() => openWorkspace(openExamples()))}>Examples</button>
      <span className="divider" />
      <button disabled={!canUndo} onClick={undo} title="Undo (Ctrl+Z)">
        Undo
      </button>
      <button disabled={!canRedo} onClick={redo} title="Redo (Ctrl+Shift+Z)">
        Redo
      </button>
      <button
        disabled={pinnedCount === 0}
        title="Forget hand-placed positions and let auto-layout place everything"
        onClick={() => {
          const doc = studioStore.getState().doc;
          if (doc) apply(relayoutOps(doc));
        }}
      >
        Re-layout
      </button>
      <button
        disabled={!hasDoc}
        title="Present the diagram full screen, one step at a time (P)"
        onClick={() => studioStore.getState().setPresenting(true)}
      >
        ▶ Present
      </button>
      <ExportMenu />
      <span className="spacer" />
      <CollabStatus />
      {path && (
        <span className={`save-state ${saveState}`} title={SAVE_STATE_HELP[saveState]}>
          {backend?.name} / {path} · {SAVE_STATE_LABEL[saveState]}
        </span>
      )}
      {backend?.canWriteInPlace && (
        <label className="autosave" title="Save automatically 1 second after each change">
          <input
            type="checkbox"
            checked={autosave}
            onChange={(e) => setAutosave(e.target.checked)}
          />
          Autosave
        </label>
      )}
      <button
        className="primary"
        disabled={!hasDoc}
        title={backend?.canWriteInPlace ? 'Save (Ctrl+S)' : 'Download the file (Ctrl+S)'}
        onClick={() => run(save)}
      >
        {backend && !backend.canWriteInPlace ? 'Download' : 'Save'}
      </button>
      <span className="divider" />
      <PanelToggles />
    </header>
  );
}
