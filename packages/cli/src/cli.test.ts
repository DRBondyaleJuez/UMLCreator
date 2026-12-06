import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';
import { readDiagram, sourceFromImage } from '@diagram/core';
import { describe, expect, it } from 'vitest';
import { defaultOutPath, EXIT, runCli, type CliIo } from './cli.js';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const FLOWCHART = 'examples/flowchart-devolucion.diagram.yaml';
const CLASS = 'examples/class-tienda-pedidos.diagram.yaml';

async function run(args: string[], cwd = repoRoot) {
  let stdout = '';
  let stderr = '';
  const io: CliIo = {
    cwd,
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
  };
  const code = await runCli(args, io);
  return { code, stdout, stderr };
}

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'dstudio-'));
}

const BROKEN = `version: 1
id: roto
type: class
title: Roto
elements:
  - id: producto
    kind: class
    name: Producto
relations:
  - id: r1
    kind: association
    from: producto
    to: prodcto
`;

describe('dstudio validate', () => {
  it('passes both PDF examples', async () => {
    const { code, stdout } = await run(['validate', FLOWCHART, CLASS]);
    expect(code).toBe(EXIT.ok);
    expect(stdout).toContain(`${FLOWCHART}: ok`);
    expect(stdout).toContain('2 files checked: 0 errors, 0 warnings');
  });

  it('prints file:line, path, message and fix, and exits 1 on errors', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'roto.diagram.yaml'), BROKEN);
    const { code, stdout } = await run(['validate', 'roto.diagram.yaml'], dir);
    expect(code).toBe(EXIT.diagramErrors);
    expect(stdout).toMatch(
      /^roto\.diagram\.yaml:13: error \[unknown-reference\] relations\[0\]\.to: .*'prodcto'.*Did you mean 'producto'\?/m,
    );
    expect(stdout).toContain('1 file checked: 1 error, 0 warnings');
  });

  it('gives JSON with --json', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'roto.diagram.yaml'), BROKEN);
    const { stdout } = await run(['validate', '--json', 'roto.diagram.yaml'], dir);
    const report = JSON.parse(stdout);
    expect(report).toMatchObject({ ok: false, errors: 1, warnings: 0 });
    expect(report.files[0].issues[0]).toMatchObject({
      severity: 'error',
      code: 'unknown-reference',
      path: 'relations[0].to',
      line: 13,
    });
  });

  it('exits 2 for a file that does not exist', async () => {
    const { code, stdout } = await run(['validate', 'no-existe.diagram.yaml']);
    expect(code).toBe(EXIT.failure);
    expect(stdout).toContain('no-existe.diagram.yaml: error cannot read file (ENOENT)');
  });

  it('exits 2 for a wrong command line', async () => {
    const { code, stderr } = await run(['validate', '--nope', FLOWCHART]);
    expect(code).toBe(EXIT.failure);
    expect(stderr).toContain("unknown option '--nope'");
  });
});

describe('dstudio render', () => {
  it('writes an SVG', async () => {
    const out = join(tempDir(), 'clases.svg');
    const { code, stdout } = await run(['render', CLASS, '--out', out]);
    expect(code).toBe(EXIT.ok);
    expect(stdout).toMatch(/Wrote .*clases\.svg \(svg, \d+×\d+\)/);
    const svg = readFileSync(out, 'utf8');
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('>ItemPedido</text>');
  });

  it('writes a PNG when asked, with the theme and legend chosen', async () => {
    const out = join(tempDir(), 'proceso.png');
    const { code, stdout } = await run([
      'render',
      FLOWCHART,
      '--out',
      out,
      '--theme',
      'dark',
      '--no-legend',
      '--scale',
      '1',
      '--json',
    ]);
    expect(code).toBe(EXIT.ok);
    const report = JSON.parse(stdout);
    expect(report).toMatchObject({ ok: true, format: 'png' });
    expect(report.width).toBeGreaterThan(500);
    const png = readFileSync(out);
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(png.length).toBe(report.bytes);
  });

  it('refuses to render a diagram with errors', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'roto.diagram.yaml'), BROKEN);
    const { code, stderr } = await run(['render', 'roto.diagram.yaml'], dir);
    expect(code).toBe(EXIT.diagramErrors);
    expect(stderr).toContain('Not rendered');
    expect(existsSync(join(dir, 'roto.svg'))).toBe(false);
  });

  it('draws one step of the storyboard with --step', async () => {
    const out = join(tempDir(), 'paso.svg');
    const { code } = await run(['render', CLASS, '--step', '3', '--out', out]);
    expect(code).toBe(EXIT.ok);
    const svg = readFileSync(out, 'utf8');
    expect(svg).toContain('class="ds-step-highlight"');
    expect(svg).toContain('@keyframes');

    const missing = await run(['render', CLASS, '--step', '9', '--out', out]);
    expect(missing.code).toBe(EXIT.failure);
    expect(missing.stderr).toContain('has 3 steps, so there is no step 9');
    const bad = await run(['render', CLASS, '--step', '0']);
    expect(bad.stderr).toContain('Use a step number');
  });

  it('puts the diagram file inside .diagram.svg and .diagram.png images', async () => {
    const dir = tempDir();
    const source = readFileSync(join(repoRoot, CLASS), 'utf8');
    writeFileSync(join(dir, 'tienda.diagram.yaml'), source);

    const svgRun = await run(['render', 'tienda.diagram.yaml', '--embed-source', '--json'], dir);
    expect(JSON.parse(svgRun.stdout)).toMatchObject({
      out: 'tienda.diagram.svg',
      embeddedSource: true,
    });
    const svg = readFileSync(join(dir, 'tienda.diagram.svg'));
    expect(sourceFromImage(svg)).toBe(source);

    // Naming the output .diagram.png is enough.
    await run(
      ['render', 'tienda.diagram.yaml', '--out', 'tienda.diagram.png', '--scale', '1'],
      dir,
    );
    const png = readFileSync(join(dir, 'tienda.diagram.png'));
    const restored = sourceFromImage(png)!;
    expect(restored).toBe(source);
    expect(readDiagram(restored).doc).toEqual(readDiagram(source).doc);
    // The text chunk's checksum is right, so image tools accept the file.
    const at = png.indexOf('iTXt');
    const length = png.readUInt32BE(at - 4);
    expect(png.readUInt32BE(at + 4 + length)).toBe(crc32(png.subarray(at, at + 4 + length)));

    await run(['render', 'tienda.diagram.yaml', '--out', 'plain.svg'], dir);
    expect(sourceFromImage(readFileSync(join(dir, 'plain.svg')))).toBeNull();
  });

  it('rejects an unknown theme', async () => {
    const { code, stderr } = await run(['render', CLASS, '--theme', 'neon']);
    expect(code).toBe(EXIT.failure);
    expect(stderr).toContain('Allowed choices are light, dark');
  });

  it('names the output after the input by default', () => {
    expect(defaultOutPath('examples/a.diagram.yaml', 'svg')).toBe('examples/a.svg');
    expect(defaultOutPath('b.yaml', 'png')).toBe('b.png');
  });
});

describe('dstudio', () => {
  it('prints help and version', async () => {
    const help = await run(['--help']);
    expect(help.code).toBe(EXIT.ok);
    expect(help.stdout).toContain('validate');
    expect(help.stdout).toContain('render');
    expect((await run(['--version'])).stdout.trim()).toBe('0.1.0');
  });
});

describe('dstudio import mermaid / export --format mermaid', () => {
  it('imports every Mermaid block of a Markdown file, named after its heading', async () => {
    const dir = tempDir();
    const { code, stdout } = await run([
      'import',
      'mermaid',
      'docs/reference/uml-examples.md',
      '--out',
      dir,
    ]);
    expect(code).toBe(EXIT.ok);
    expect(stdout.match(/^Created /gm)).toHaveLength(5);
    const yaml = readFileSync(join(dir, 'sequence-checkout.diagram.yaml'), 'utf8');
    expect(yaml).toContain('type: sequence');
    expect(yaml).toContain('Confirmación pago');
  });

  it('reports skipped syntax with file:line and still writes the diagram', async () => {
    const dir = tempDir();
    writeFileSync(
      join(dir, 'flujo.mmd'),
      'flowchart TD\n  A[Inicio] --> B[Fin]\n  style A fill:#f00\n',
    );
    const { code, stderr } = await run(['import', 'mermaid', 'flujo.mmd'], dir);
    expect(code).toBe(EXIT.ok);
    expect(stderr).toContain('flujo.mmd:3: warning [unsupported-syntax]');
    expect(existsSync(join(dir, 'flujo.diagram.yaml'))).toBe(true);
  });

  it('exits 1 and writes nothing for a diagram kind it cannot import', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'tarta.mmd'), 'pie title Ventas\n  "A" : 1\n');
    const { code, stdout } = await run(['import', 'mermaid', 'tarta.mmd', '--json'], dir);
    expect(code).toBe(EXIT.diagramErrors);
    expect(JSON.parse(stdout).files[0]).toMatchObject({ ok: false, written: false });
    expect(existsSync(join(dir, 'tarta.diagram.yaml'))).toBe(false);
  });

  it('exports a class diagram as Mermaid text', async () => {
    const { code, stdout } = await run(['export', CLASS, '--format', 'mermaid']);
    expect(code).toBe(EXIT.ok);
    expect(stdout.startsWith('classDiagram\n')).toBe(true);
    expect(stdout).toContain('*--');
  });

  it('exports the storyboard as an animated SVG next to the input', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'tienda.diagram.yaml'), readFileSync(join(repoRoot, CLASS)));
    const { code, stdout } = await run(
      ['export', 'tienda.diagram.yaml', '--format', 'animated-svg', '--interval', '1500'],
      dir,
    );
    expect(code).toBe(EXIT.ok);
    expect(stdout).toMatch(/Wrote tienda\.animated\.svg \(animated svg, 3 steps × 1500 ms/);
    const svg = readFileSync(join(dir, 'tienda.animated.svg'), 'utf8');
    expect(svg).toContain('animation:4500ms');

    const still = await run(['export', FLOWCHART, '--format', 'animated-svg', '--json']);
    expect(still.code).toBe(EXIT.failure);
    expect(JSON.parse(still.stdout)).toMatchObject({ ok: false, fix: expect.any(String) });
    const fast = await run(['export', CLASS, '--format', 'animated-svg', '--interval', '50']);
    expect(fast.stderr).toContain('Use a number of milliseconds from 500');
  });

  it('exports a self-contained interactive HTML page next to the input', async () => {
    const dir = tempDir();
    const source = readFileSync(join(repoRoot, CLASS), 'utf8');
    writeFileSync(join(dir, 'tienda.diagram.yaml'), source);
    const { code, stdout } = await run(
      ['export', 'tienda.diagram.yaml', '--format', 'html', '--json'],
      dir,
    );
    expect(code).toBe(EXIT.ok);
    expect(JSON.parse(stdout)).toMatchObject({ ok: true, out: 'tienda.html', format: 'html' });
    const html = readFileSync(join(dir, 'tienda.html'), 'utf8');
    expect(html).toContain('mountViewer');
    // "Download source" gives back the file exactly as it was, under its own name.
    const data = JSON.parse(/id="ds-data">(.*)<\/script>/.exec(html)![1]!);
    expect(data).toMatchObject({ source, fileName: 'tienda.diagram.yaml' });
  });

  it('refuses types Mermaid export does not cover', async () => {
    const { code, stdout } = await run([
      'export',
      'examples/er-tienda.diagram.yaml',
      '--format',
      'mermaid',
      '--json',
    ]);
    expect(code).toBe(EXIT.diagramErrors);
    expect(JSON.parse(stdout).issues[0].code).toBe('unsupported-syntax');
  });
});

describe('dstudio import plantuml / export --format drawio', () => {
  const fixtures = join(repoRoot, 'packages/core/src/__fixtures__');

  it('imports a PlantUML class diagram and reports skipped syntax with its line', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'tienda.puml'), readFileSync(join(fixtures, 'tienda.class.puml')));
    const { code, stdout, stderr } = await run(['import', 'plantuml', 'tienda.puml'], dir);
    expect(code).toBe(EXIT.ok);
    expect(stdout).toMatch(/^Created .*tienda\.diagram\.yaml \(class, 7 elements, 7 relations\)/);
    expect(stderr).toContain('tienda.puml:4: warning [unsupported-syntax]');
    const yaml = readFileSync(join(dir, 'tienda.diagram.yaml'), 'utf8');
    expect(yaml).toContain('Línea de pedido');
    expect(readDiagram(yaml).issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('imports a sequence diagram with --json, and will not overwrite without --force', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'pago.puml'), readFileSync(join(fixtures, 'pago.sequence.puml')));
    const first = await run(['import', 'plantuml', 'pago.puml', '--json'], dir);
    expect(first.code).toBe(EXIT.ok);
    expect(JSON.parse(first.stdout).files[0]).toMatchObject({
      ok: true,
      written: true,
      type: 'sequence',
    });
    const again = await run(['import', 'plantuml', 'pago.puml'], dir);
    expect(again.code).toBe(EXIT.failure);
    expect((await run(['import', 'plantuml', 'pago.puml', '--force'], dir)).code).toBe(EXIT.ok);
  });

  it('exits 1 and writes nothing for a diagram kind it cannot import', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'flujo.puml'), '@startuml\nstart\n:hola;\nstop\n@enduml\n');
    const { code } = await run(['import', 'plantuml', 'flujo.puml'], dir);
    expect(code).toBe(EXIT.diagramErrors);
    expect(existsSync(join(dir, 'flujo.diagram.yaml'))).toBe(false);
  });

  it('exports draw.io XML next to the input, one cell per element and relation', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'tienda.diagram.yaml'), readFileSync(join(repoRoot, CLASS)));
    const { code, stdout } = await run(
      ['export', 'tienda.diagram.yaml', '--format', 'drawio'],
      dir,
    );
    expect(code).toBe(EXIT.ok);
    expect(stdout).toBe('Wrote tienda.drawio (draw.io, 4 elements, 3 relations)\n');
    const xml = readFileSync(join(dir, 'tienda.drawio'), 'utf8');
    expect(xml.startsWith('<mxfile>')).toBe(true);
    expect(xml.match(/vertex="1"/g)).toHaveLength(4);
    expect(xml.match(/edge="1"/g)).toHaveLength(3);
    expect(xml).toContain('Tienda online – modelo de pedidos');
  });
});
