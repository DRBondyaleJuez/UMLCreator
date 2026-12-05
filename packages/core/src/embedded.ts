/**
 * Images that carry their source: an exported SVG or PNG holds the `.diagram.yaml` text it was
 * drawn from, so dropping the image back into the studio restores the editable diagram.
 *
 * - SVG: `<metadata id="ds-source">` with the YAML in base64 (any text survives XML that way).
 * - PNG: an `iTXt` chunk (PNG's UTF-8 text chunk) with the keyword `diagram-studio-source`.
 *
 * Pure byte and string work, no Node or browser APIs, so the CLI and the studio share it.
 */

export const SOURCE_KEYWORD = 'diagram-studio-source';
const SVG_METADATA = /<metadata\b[^>]*\bid="ds-source"[^>]*>([A-Za-z0-9+/=\s]*)<\/metadata>/;
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

// ---- UTF-8 (TextEncoder is not part of plain JavaScript, so core does it itself)

export function utf8Encode(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 63),
        0x80 | ((code >> 6) & 63),
        0x80 | (code & 63),
      );
    }
  }
  return Uint8Array.from(bytes);
}

export function utf8Decode(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i]!;
    const extra = b < 0x80 ? 0 : b >= 0xf0 ? 3 : b >= 0xe0 ? 2 : 1;
    let code = extra === 0 ? b : b & (0x3f >> extra);
    for (let k = 1; k <= extra; k++) code = (code << 6) | ((bytes[i + k] ?? 0) & 63);
    text += String.fromCodePoint(code);
    i += extra + 1;
  }
  return text;
}

// ---- base64

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function base64Encode(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b, c] = [bytes[i]!, bytes[i + 1], bytes[i + 2]];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += ALPHABET[n >> 18]! + ALPHABET[(n >> 12) & 63]!;
    out += b === undefined ? '=' : ALPHABET[(n >> 6) & 63]!;
    out += c === undefined ? '=' : ALPHABET[n & 63]!;
  }
  return out;
}

export function base64Decode(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const chunk = clean.slice(i, i + 4);
    const n =
      [...chunk].reduce((acc, ch) => (acc << 6) | ALPHABET.indexOf(ch), 0) <<
      (6 * (4 - chunk.length));
    bytes.push((n >> 16) & 255);
    if (chunk.length > 2) bytes.push((n >> 8) & 255);
    if (chunk.length > 3) bytes.push(n & 255);
  }
  return Uint8Array.from(bytes);
}

// ---- SVG

/** The SVG with `source` inside a `<metadata>` element right after the opening tag. */
export function svgWithSource(svg: string, source: string): string {
  const open = /<svg\b[^>]*>/.exec(svg);
  if (!open) throw new Error('Not an SVG: there is no <svg> tag.');
  const at = open.index + open[0].length;
  const encoded = base64Encode(utf8Encode(source)).replace(/.{1,76}/g, '$&\n');
  const metadata =
    `\n<metadata id="ds-source" data-format="${SOURCE_KEYWORD}" data-encoding="base64">\n` +
    `${encoded}</metadata>`;
  return svg.slice(0, at) + metadata + svg.slice(at);
}

export function sourceFromSvg(svg: string): string | null {
  const match = SVG_METADATA.exec(svg);
  return match ? utf8Decode(base64Decode(match[1]!)) : null;
}

// ---- PNG

let crcTable: Uint32Array | undefined;

function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function isPng(bytes: Uint8Array): boolean {
  return PNG_SIGNATURE.every((b, i) => bytes[i] === b);
}

interface PngChunk {
  type: string;
  /** Offset of the chunk's length field. */
  start: number;
  data: Uint8Array;
}

function* pngChunks(png: Uint8Array): Generator<PngChunk> {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  for (let at = 8; at + 12 <= png.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    yield { type, start: at, data: png.subarray(at + 8, at + 8 + length) };
    at += 12 + length;
  }
}

/** The PNG with an `iTXt` chunk holding `source`, placed just before the end chunk. */
export function pngWithSource(png: Uint8Array, source: string): Uint8Array {
  if (!isPng(png)) throw new Error('Not a PNG file.');
  const end = [...pngChunks(png)].find((chunk) => chunk.type === 'IEND');
  if (!end) throw new Error('This PNG has no end chunk.');
  // keyword \0, compression flag 0, method 0, language tag "" \0, translated keyword "" \0, text.
  const body = Uint8Array.from([
    ...utf8Encode('iTXt'),
    ...utf8Encode(SOURCE_KEYWORD),
    0,
    0,
    0,
    0,
    0,
    ...utf8Encode(source),
  ]);
  const chunk = new Uint8Array(body.length + 8);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, body.length - 4);
  chunk.set(body, 4);
  view.setUint32(body.length + 4, crc32(body));
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, end.start), 0);
  out.set(chunk, end.start);
  out.set(png.subarray(end.start), end.start + chunk.length);
  return out;
}

export function sourceFromPng(png: Uint8Array): string | null {
  if (!isPng(png)) return null;
  const keyword = utf8Encode(SOURCE_KEYWORD);
  for (const chunk of pngChunks(png)) {
    if (chunk.type !== 'iTXt') continue;
    const data = chunk.data;
    if (data[keyword.length] !== 0 || !keyword.every((b, i) => data[i] === b)) continue;
    // Uncompressed text only (compression flag 0), which is what pngWithSource writes.
    if (data[keyword.length + 1] !== 0) continue;
    let at = keyword.length + 3;
    at = data.indexOf(0, at) + 1; // language tag
    at = data.indexOf(0, at) + 1; // translated keyword
    if (at === 0) continue;
    return utf8Decode(data.subarray(at));
  }
  return null;
}

/** The diagram source carried by an SVG or PNG file's bytes, or null when it carries none. */
export function sourceFromImage(bytes: Uint8Array): string | null {
  return isPng(bytes) ? sourceFromPng(bytes) : sourceFromSvg(utf8Decode(bytes));
}
