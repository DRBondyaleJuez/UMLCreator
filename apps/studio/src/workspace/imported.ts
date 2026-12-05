/**
 * Files dropped or pasted into the studio: a .diagram.yaml file, or an image exported with its
 * source inside (.diagram.svg / .diagram.png, see core's embedded.ts).
 */
import { readDiagram, sourceFromImage, sourceFromSvg } from '@diagram/core';

export type Imported = { name: string; text: string } | { error: string };

const IMAGE = /(\.diagram)?\.(svg|png)$/i;
const YAML = /\.ya?ml$/i;

/** `tienda.diagram.png` → `tienda.diagram.yaml`. */
export function restoredName(fileName: string): string {
  const base = fileName.replace(IMAGE, '').replace(/(\.diagram)?\.ya?ml$/i, '');
  return `${base || 'restored'}.diagram.yaml`;
}

export async function importFile(file: File): Promise<Imported> {
  if (YAML.test(file.name)) return { name: restoredName(file.name), text: await file.text() };
  if (IMAGE.test(file.name) || file.type === 'image/svg+xml' || file.type === 'image/png') {
    const text = sourceFromImage(new Uint8Array(await file.arrayBuffer()));
    if (text !== null) return { name: restoredName(file.name), text };
    return {
      error:
        `${file.name} doesn't carry a diagram. Only images exported with their source do ` +
        '(.diagram.svg, .diagram.png); copying an image from a web page drops it.',
    };
  }
  return { error: `${file.name}: drop a .diagram.svg, .diagram.png or .diagram.yaml file.` };
}

/** Pasted text: SVG markup that carries a source, or a diagram's YAML itself. */
export function importText(text: string): Imported | null {
  const fromSvg = sourceFromSvg(text);
  const source = fromSvg ?? text;
  const doc = readDiagram(source).doc;
  if (!doc)
    return fromSvg === null ? null : { error: 'The pasted SVG carries an invalid diagram.' };
  return { name: `${doc.id}.diagram.yaml`, text: source };
}
