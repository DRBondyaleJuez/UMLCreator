import { studioTitle } from './studioTitle.js';

/** Placeholder screen until task 3.1 builds the real app shell. */
export function App() {
  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 32 }}>
      <h1>{studioTitle()}</h1>
      <p>The editor arrives in phase 3. See docs/roadmap.md.</p>
    </main>
  );
}
