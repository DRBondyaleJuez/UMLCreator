import { HidePanelButton } from '../layout/PanelControls.js';
import { studioStore, useStudio } from '../store.js';

export function FileList() {
  const files = useStudio((s) => s.files);
  const current = useStudio((s) => s.path);
  const backend = useStudio((s) => s.backend);

  const open = async (path: string) => {
    const state = studioStore.getState();
    if (state.dirty && !window.confirm(`Discard unsaved changes to ${state.path}?`)) return;
    try {
      await state.openFile(path);
    } catch (error) {
      studioStore.setState({ message: error instanceof Error ? error.message : String(error) });
    }
  };

  return (
    <nav className="panel files" aria-label="Diagram files">
      <div className="panel-head">
        <h2>{backend ? backend.name : 'Files'}</h2>
        <HidePanelButton panel="files" />
      </div>
      <div className="panel-body">
        {backend && files.length === 0 && <p className="empty">No *.diagram.yaml files here.</p>}
        <ul>
          {files.map((file) => (
            <li key={file}>
              <button aria-current={file === current} title={file} onClick={() => open(file)}>
                {file.replace(/\.diagram\.ya?ml$/i, '')}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
