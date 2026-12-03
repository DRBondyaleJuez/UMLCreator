import { useEffect } from 'react';
import { BottomPanel } from './components/BottomPanel.js';
import { DiagramCanvas } from './canvas/DiagramCanvas.js';
import { CanvasArea } from './components/CanvasArea.js';
import { FileList } from './components/FileList.js';
import { Inspector } from './components/Inspector.js';
import { Toolbar } from './components/Toolbar.js';
import { studioStore, useStudio } from './store.js';
import { stressCountFromUrl, stressWorkspace } from './workspace/stress.js';

/** The app shell: toolbar, file list, canvas, inspector, bottom panel and status bar. */
export function App() {
  const message = useStudio((s) => s.message);

  useEffect(() => {
    const count = stressCountFromUrl(window.location.search);
    if (count) void studioStore.getState().openWorkspace(stressWorkspace(count));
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

  return (
    <div className="studio">
      <Toolbar />
      <FileList />
      <main className="canvas" aria-label="Canvas">
        <CanvasArea>
          <DiagramCanvas />
        </CanvasArea>
      </main>
      <Inspector />
      <BottomPanel />
      <footer className="status" role="status">
        {message}
      </footer>
    </div>
  );
}
