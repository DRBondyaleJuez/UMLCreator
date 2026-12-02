import { useRef } from 'react';
import { studioStore, useStudio } from '../store.js';
import {
  canOpenFolder,
  openExamples,
  openFolder,
  openUploadedFiles,
} from '../workspace/sources.js';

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
  const dirty = useStudio((s) => s.dirty);
  const hasDoc = useStudio((s) => s.doc !== null);
  const upload = useRef<HTMLInputElement>(null);
  const { openWorkspace, save } = studioStore.getState();

  return (
    <header className="toolbar">
      <span className="title">Diagram Studio</span>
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
      <span className="spacer" />
      {path && (
        <span className={`save-state${dirty ? ' dirty' : ''}`}>
          {backend?.name} / {path} · {dirty ? 'unsaved changes' : 'saved'}
        </span>
      )}
      <button
        className="primary"
        disabled={!hasDoc}
        title={backend?.canWriteInPlace ? 'Save (Ctrl+S)' : 'Download the file (Ctrl+S)'}
        onClick={() => run(save)}
      >
        {backend && !backend.canWriteInPlace ? 'Download' : 'Save'}
      </button>
    </header>
  );
}
