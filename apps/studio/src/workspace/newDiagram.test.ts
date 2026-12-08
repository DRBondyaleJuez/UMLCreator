import { readFileSync } from 'node:fs';
import { readDiagram } from '@diagram/core';
import { describe, expect, it } from 'vitest';
import { createStudioStore } from '../store.js';
import { memoryBackend } from './backend.js';
import { buildDiagram, fileNameFor, normalizeFileName } from './newDiagram.js';
import { exampleTemplates } from './sources.js';

const tiendaText = readFileSync(
  new URL('../../../../examples/class-tienda-pedidos.diagram.yaml', import.meta.url),
  'utf8',
);
const tienda = (() => {
  const result = readDiagram(tiendaText);
  if (!result.ok) throw new Error('example does not read');
  return result.doc;
})();

describe('file names', () => {
  it('derives the file name from the title', () => {
    expect(fileNameFor('Pedidos del día')).toBe('pedidos-del-dia.diagram.yaml');
    expect(fileNameFor('¿?')).toBe('diagram.diagram.yaml');
  });

  it('makes typed names diagram files', () => {
    expect(normalizeFileName(' notas ')).toBe('notas.diagram.yaml');
    expect(normalizeFileName('a.yaml')).toBe('a.diagram.yaml');
    expect(normalizeFileName('docs/b.diagram.yaml')).toBe('docs/b.diagram.yaml');
    expect(normalizeFileName('  ')).toBe('');
  });
});

describe('buildDiagram', () => {
  it('makes a blank diagram of the chosen type', () => {
    const doc = buildDiagram({ kind: 'blank', type: 'sequence' }, 'Pago', 'pago.diagram.yaml');
    expect(doc).toMatchObject({ type: 'sequence', title: 'Pago', id: 'pago', elements: [] });
  });

  it('copies a template under a new title', () => {
    const doc = buildDiagram({ kind: 'template', doc: tienda }, 'Mi tienda', 'x.diagram.yaml');
    expect(doc).toMatchObject({ type: 'class', title: 'Mi tienda', id: 'mi-tienda' });
    expect(doc.elements).toEqual(tienda.elements);
  });

  it('refuses an empty title', () => {
    expect(() => buildDiagram({ kind: 'blank', type: 'class' }, ' ', 'a.diagram.yaml')).toThrow(
      /title is empty/,
    );
  });
});

describe('exampleTemplates', () => {
  it('offers every bundled example', () => {
    const templates = exampleTemplates();
    expect(templates.length).toBeGreaterThanOrEqual(15);
    expect(templates.map((t) => t.file)).toContain('class-tienda-pedidos.diagram.yaml');
  });
});

describe('createFile', () => {
  it('starts a new in-browser project when nothing is open', async () => {
    const store = createStudioStore();
    const doc = buildDiagram({ kind: 'template', doc: tienda }, 'Mi tienda', 'x.diagram.yaml');
    await store.getState().createFile('mi-tienda.diagram.yaml', doc);

    const state = store.getState();
    expect(state.backend?.name).toBe('New project');
    expect(state).toMatchObject({
      path: 'mi-tienda.diagram.yaml',
      files: ['mi-tienda.diagram.yaml'],
      dirty: true,
      saveState: 'unsaved',
      message: 'Created mi-tienda.diagram.yaml. Save to keep it.',
    });
    expect(state.text()).toContain('title: Mi tienda');
    expect(state.text()).not.toContain('$schema');
  });

  it('adds to the open workspace without overwriting a file of the same name', async () => {
    const store = createStudioStore();
    await store
      .getState()
      .openWorkspace(memoryBackend('Mi carpeta', { 'pago.diagram.yaml': tiendaText }));
    const doc = buildDiagram({ kind: 'blank', type: 'sequence' }, 'Pago', 'pago.diagram.yaml');
    await store.getState().createFile('pago.diagram.yaml', doc);

    const state = store.getState();
    expect(state.backend?.name).toBe('Mi carpeta');
    expect(state.path).toBe('pago-2.diagram.yaml');
    expect(state.files).toEqual(['pago-2.diagram.yaml', 'pago.diagram.yaml']);
    expect(state.doc?.type).toBe('sequence');
    // Autosave is on and the workspace saves in place: the file is written straight away.
    expect(state).toMatchObject({ saveState: 'saved', message: 'Created pago-2.diagram.yaml.' });
    expect(await state.backend!.read('pago-2.diagram.yaml')).toContain('type: sequence');
  });
});
