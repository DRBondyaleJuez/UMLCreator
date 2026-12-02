import { useEffect } from 'react';
import { BottomPanel } from './components/BottomPanel.js';
import { CanvasPreview } from './components/CanvasPreview.js';
import { FileList } from './components/FileList.js';
import { Inspector } from './components/Inspector.js';
import { Toolbar } from './components/Toolbar.js';
import { studioStore, useStudio } from './store.js';

/** The app shell: toolbar, file list, canvas, inspector, bottom panel and status bar. */
export function App() {
  const message = useStudio((s) => s.message);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void studioStore.getState().save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="studio">
      <Toolbar />
      <FileList />
      <main className="canvas" aria-label="Canvas">
        <CanvasPreview />
      </main>
      <Inspector />
      <BottomPanel />
      <footer className="status" role="status">
        {message}
      </footer>
    </div>
  );
}
