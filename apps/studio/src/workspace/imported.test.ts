import { readFileSync } from 'node:fs';
import { pngWithSource, svgWithSource } from '@diagram/core';
import { describe, expect, it } from 'vitest';
import { createStudioStore } from '../store.js';
import { importFile, importText, restoredName } from './imported.js';

const tienda = readFileSync(
  new URL('../../../../examples/class-tienda-pedidos.diagram.yaml', import.meta.url),
  'utf8',
);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>';
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('importFile', () => {
  it('reads the source back from .diagram.svg and .diagram.png images', async () => {
    const svg = new File([svgWithSource(SVG, tienda)], 'tienda.diagram.svg', {
      type: 'image/svg+xml',
    });
    expect(await importFile(svg)).toEqual({ name: 'tienda.diagram.yaml', text: tienda });
    const png = new File([pngWithSource(new Uint8Array(TINY_PNG), tienda)], 'tienda.diagram.png');
    expect(await importFile(png)).toEqual({ name: 'tienda.diagram.yaml', text: tienda });
  });

  it('explains images without a source and other files', async () => {
    const plain = await importFile(new File([SVG], 'foto.svg'));
    expect(plain).toMatchObject({ error: expect.stringContaining("doesn't carry a diagram") });
    expect(await importFile(new File(['x'], 'notas.txt'))).toMatchObject({
      error: expect.stringContaining('drop a .diagram.svg'),
    });
  });

  it('names restored files after the image', () => {
    expect(restoredName('a.diagram.png')).toBe('a.diagram.yaml');
    expect(restoredName('captura.svg')).toBe('captura.diagram.yaml');
    expect(restoredName('b.yaml')).toBe('b.diagram.yaml');
  });
});

describe('importText', () => {
  it('accepts pasted SVG markup with a source, or YAML, and ignores other text', () => {
    expect(importText(svgWithSource(SVG, tienda))).toEqual({
      name: 'tienda-pedidos-clases.diagram.yaml',
      text: tienda,
    });
    expect(importText(tienda)).toMatchObject({ name: 'tienda-pedidos-clases.diagram.yaml' });
    expect(importText('hola')).toBeNull();
  });
});

describe('restoreFile', () => {
  it('opens the restored document as a new unsaved file, identical to the exported one', async () => {
    const store = createStudioStore();
    const image = pngWithSource(new Uint8Array(TINY_PNG), tienda);
    const imported = await importFile(new File([image], 'tienda.diagram.png'));
    if ('error' in imported) throw new Error(imported.error);
    await store.getState().restoreFile(imported.name, imported.text);

    const state = store.getState();
    expect(state.backend?.name).toBe('Restored files');
    expect(state).toMatchObject({ path: 'tienda.diagram.yaml', dirty: true, saveState: 'unsaved' });
    expect(state.text()).toBe(tienda);

    // A second, different file with the same name gets its own name.
    await store
      .getState()
      .restoreFile('tienda.diagram.yaml', tienda.replace('Cliente', 'Comprador'));
    expect(store.getState().path).toBe('tienda-2.diagram.yaml');
    expect(store.getState().files).toEqual(['tienda-2.diagram.yaml', 'tienda.diagram.yaml']);
  });
});
