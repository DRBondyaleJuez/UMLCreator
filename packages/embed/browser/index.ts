// Browser entry of @diagram/embed: the viewer, the <diagram-view> element and loading helpers.
// Pages bundle it with Vite (apps/site); it needs the DOM, so it is kept out of src/.
export { DiagramViewElement, defineDiagramView } from './element.js';
export {
  dedent,
  LoadError,
  loadDiagram,
  MAX_SOURCE_BYTES,
  parseDiagram,
  rawUrl,
  resolveSource,
  showDiagram,
  showError,
  showLoading,
} from './load.js';
export type { LoadedDiagram, ShownDiagram } from './load.js';
export { mountViewer } from './viewer.js';
