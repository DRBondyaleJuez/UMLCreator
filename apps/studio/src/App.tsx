import { useEffect } from 'react';
import { DiagramCanvas } from './canvas/DiagramCanvas.js';
import { CanvasArea } from './components/CanvasArea.js';
import { ConflictBanner } from './components/ConflictBanner.js';
import { FileList } from './components/FileList.js';
import { Inspector } from './components/Inspector.js';
import { SourcePanel } from './components/SourcePanel.js';
import { Toolbar } from './components/Toolbar.js';
import { Splitter } from './layout/PanelControls.js';
import { gridTemplate, usePanels } from './layout/panels.js';
import { studioStore, useStudio } from './store.js';
import { connectServer } from './workspace/serverBackend.js';
import { stressCountFromUrl, stressWorkspace } from './workspace/stress.js';

/**
 * The app shell: toolbar, then file list | canvas | source panel, the inspector underneath, and the
 * status bar. Every panel can be hidden and resized; see layout/panels.ts.
 */
export function App() {
  const message = useStudio((s) => s.message);
  const panels = usePanels((s) => s.panels);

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

  const grid = gridTemplate(panels);

  return (
    <div
      className="studio"
      style={{ gridTemplateColumns: grid.columns, gridTemplateRows: grid.rows }}
    >
      <Toolbar />
      {panels.files.open && (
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
      {panels.source.open && (
        <>
          <Splitter panel="source" />
          <SourcePanel />
        </>
      )}
      {panels.inspector.open && (
        <>
          <Splitter panel="inspector" />
          <Inspector />
        </>
      )}
      <footer className="status" role="status">
        {message}
      </footer>
    </div>
  );
}
