import { describe, expect, it } from 'vitest';
import { clampSize, defaultPanels, gridTemplate, loadPanels, panelStore } from './panels.js';

describe('clampSize', () => {
  it('keeps a panel between its minimum and its share of the window', () => {
    expect(clampSize('files', 50, 1600)).toBe(140);
    expect(clampSize('files', 300, 1600)).toBe(300);
    // Files may take at most 30% of a 1000px window.
    expect(clampSize('files', 900, 1000)).toBe(300);
    // In a tiny window the minimum still wins, so the panel stays usable.
    expect(clampSize('source', 900, 300)).toBe(260);
  });
});

describe('loadPanels', () => {
  it('starts with every panel open at its default size', () => {
    expect(loadPanels(null)).toEqual(defaultPanels());
    expect(defaultPanels().inspector).toEqual({ open: true, size: 220 });
  });

  it('restores saved panels and ignores anything malformed', () => {
    const panels = loadPanels(
      JSON.stringify({ files: { open: false, size: 260.4 }, source: { size: 'big' }, x: 1 }),
    );
    expect(panels.files).toEqual({ open: false, size: 260 });
    expect(panels.source).toEqual(defaultPanels().source);
    expect(loadPanels('not json')).toEqual(defaultPanels());
    expect(loadPanels(JSON.stringify({ inspector: { size: 10 } })).inspector.size).toBe(120);
  });
});

describe('gridTemplate', () => {
  it('gives each open panel a track and a splitter, and hidden ones nothing', () => {
    const panels = defaultPanels();
    expect(gridTemplate(panels)).toEqual({
      columns:
        'min(220px, 30vw) var(--splitter-size) minmax(0, 1fr) var(--splitter-size) min(380px, 50vw)',
      rows: 'auto minmax(0, 1fr) var(--splitter-size) min(220px, 60vh) auto',
    });
    panels.source.open = false;
    panels.inspector.open = false;
    const hidden = gridTemplate(panels);
    expect(hidden.columns.endsWith('minmax(0, 1fr) 0px 0px')).toBe(true);
    expect(hidden.rows).toBe('auto minmax(0, 1fr) 0px 0px auto');
  });
});

describe('panelStore', () => {
  it('toggles, resizes within limits and resets', () => {
    const { toggle, resize, reset } = panelStore.getState();
    toggle('files');
    expect(panelStore.getState().panels.files.open).toBe(false);
    toggle('files');
    resize('inspector', 5000, 800);
    expect(panelStore.getState().panels.inspector.size).toBe(480);
    reset('inspector');
    expect(panelStore.getState().panels.inspector.size).toBe(220);
  });
});
