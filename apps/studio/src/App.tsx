import { useEffect, useState } from 'react';
import { DiagramCanvas } from './canvas/DiagramCanvas.js';
import { startCollab } from './collab/session.js';
import { CanvasArea } from './components/CanvasArea.js';
import { ConflictBanner } from './components/ConflictBanner.js';
import { FileList } from './components/FileList.js';
import { Inspector } from './components/Inspector.js';
import { SourcePanel } from './components/SourcePanel.js';
import { Toolbar } from './components/Toolbar.js';
import { Splitter } from './layout/PanelControls.js';
import { gridTemplate, usePanels } from './layout/panels.js';
import { studioStore, useStudio } from './store.js';
import { importFile, importText, type Imported } from './workspace/imported.js';
import { connectServer } from './workspace/serverBackend.js';
import { stressCountFromUrl, stressWorkspace } from './workspace/stress.js';

const PRESENTING_GRID = {
  columns: '0px 0px minmax(0, 1fr) 0px 0px',
  rows: '0px minmax(0, 1fr) 0px 0px 0px',
};

/**
 * The app shell: toolbar, then file list | canvas | source panel, the inspector underneath, and the
 * status bar. Every panel can be hidden and resized; see layout/panels.ts.
 */
export function App() {
  const message = useStudio((s) => s.message);
  const panels = usePanels((s) => s.panels);
  const presenting = useStudio((s) => s.presenting);
  const [dropping, setDropping] = useState(false);

  useEffect(() => {
    const count = stressCountFromUrl(window.location.search);
    if (count) {
      void studioStore.getState().openWorkspace(stressWorkspace(count));
      return;
    }
    // Served by `dstudio studio <folder>`: open that folder, with live reload.
    void connectServer().then((backend) => {
      if (backend && !studioStore.getState().backend) {
        void studioStore.getState().openWorkspace(backend);
      }
    });
  }, []);

  // Real-time collaboration: does nothing unless the server was started with --collab.
  useEffect(() => startCollab(studioStore), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void studioStore.getState().save();
      }
    };
    // Closing the tab with unsaved changes asks first, so work is never lost silently.
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (studioStore.getState().dirty) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, []);

  // Drop or paste a .diagram.svg/.png (an image that carries its source) or a .diagram.yaml file
  // anywhere to open it. Drags from the palette carry no files and are left to the canvas.
  useEffect(() => {
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
    const open = async (items: Promise<Imported>[]) => {
      for (const item of await Promise.all(items)) {
        if ('error' in item) studioStore.setState({ message: item.error });
        else await studioStore.getState().restoreFile(item.name, item.text);
      }
    };
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault(); // Without this the browser would open the file itself.
      event.dataTransfer!.dropEffect = 'copy';
      setDropping(true);
    };
    const onDragLeave = (event: DragEvent) => {
      if (!event.relatedTarget) setDropping(false);
    };
    const onDrop = (event: DragEvent) => {
      setDropping(false);
      if (!hasFiles(event)) return;
      event.preventDefault();
      void open([...event.dataTransfer!.files].map(importFile));
    };
    const onPaste = (event: ClipboardEvent) => {
      const data = event.clipboardData;
      if (!data) return;
      if (data.files.length > 0) {
        event.preventDefault();
        void open([...data.files].map(importFile));
        return;
      }
      // Text goes to whatever is being typed in; elsewhere, diagram text or SVG opens.
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"], .cm-editor')) return;
      const item = importText(data.getData('text/plain'));
      if (!item) return;
      event.preventDefault();
      void open([Promise.resolve(item)]);
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('paste', onPaste);
    };
  }, []);

  // Presenting gives the whole window to the canvas; the panels come back as they were.
  const grid = presenting ? PRESENTING_GRID : gridTemplate(panels);
  const show = (id: keyof typeof panels) => !presenting && panels[id].open;

  return (
    <div
      className={`studio${presenting ? ' presenting' : ''}${dropping ? ' dropping' : ''}`}
      style={{ gridTemplateColumns: grid.columns, gridTemplateRows: grid.rows }}
    >
      {!presenting && <Toolbar />}
      {show('files') && (
        <>
          <FileList />
          <Splitter panel="files" />
        </>
      )}
      <main className="canvas" aria-label="Canvas">
        <ConflictBanner />
        <CanvasArea>
          <DiagramCanvas />
        </CanvasArea>
      </main>
      {show('source') && (
        <>
          <Splitter panel="source" />
          <SourcePanel />
        </>
      )}
      {show('inspector') && (
        <>
          <Splitter panel="inspector" />
          <Inspector />
        </>
      )}
      {!presenting && (
        <footer className="status" role="status">
          {message}
        </footer>
      )}
    </div>
  );
}
