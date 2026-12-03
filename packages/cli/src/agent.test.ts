import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readDiagram } from '@diagram/core';
import { describe, expect, it } from 'vitest';
import { EXIT, runCli, type CliIo } from './cli.js';

async function run(args: string[], cwd: string, stdinText = '') {
  let stdout = '';
  let stderr = '';
  const io: CliIo = {
    cwd,
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
    stdin: async () => stdinText,
  };
  const code = await runCli(args, io);
  return { code, stdout, stderr, json: () => JSON.parse(stdout) };
}

const tmp = () => mkdtempSync(join(tmpdir(), 'dstudio-agent-'));

describe('agent commands', () => {
  it('lists types and kinds', async () => {
    const { code, json } = await run(['types', '--json'], tmp());
    expect(code).toBe(EXIT.ok);
    expect(json().map((t: { type: string }) => t.type)).toEqual(
      expect.arrayContaining(['flowchart', 'class', 'usecase', 'component']),
    );
    expect(json()[1].relationKinds).toContain('composition');
  });

  it('prints the JSON Schema, for all types or one', async () => {
    const all = (await run(['schema'], tmp())).json();
    expect(JSON.stringify(all)).toContain('"flowchart"');
    const cls = (await run(['schema', 'class'], tmp())).json();
    expect(cls.title).toBe('Diagram Studio class document');
    expect(JSON.stringify(cls)).not.toContain('"decision"');
    const bad = await run(['schema', 'clase', '--json'], tmp());
    expect(bad.code).toBe(EXIT.failure);
    expect(bad.json()).toMatchObject({
      ok: false,
      fix: expect.stringMatching(/^Use one of: flowchart, class, usecase, component/),
    });
  });

  it('builds a diagram from nothing with new, ops and describe, then validates and renders it', async () => {
    const dir = tmp();
    const file = 'docs/pagos.diagram.yaml';
    const created = await run(
      ['new', file, '--type', 'class', '--title', 'Pagos – modelo', '--json'],
      dir,
    );
    expect(created.code).toBe(EXIT.ok);
    expect(created.json()).toMatchObject({ ok: true, id: 'pagos-modelo', elements: [] });
    const text = readFileSync(join(dir, file), 'utf8');
    expect(text).toMatch(/^\$schema: .*packages\/core\/schema\/v1\.json$/m);

    const ops = [
      { op: 'addElement', element: { id: 'pedido', kind: 'class', name: 'Pedido' } },
      {
        op: 'addElement',
        element: { id: 'pago', kind: 'class', name: 'Pago', attributes: ['+importe: Double'] },
      },
      {
        op: 'addRelation',
        relation: {
          id: 'pedido-genera-pago',
          kind: 'association',
          from: 'pedido',
          to: 'pago',
          label: 'genera',
        },
      },
    ];
    const applied = await run(['ops', file, '--ops', JSON.stringify(ops), '--json'], dir);
    expect(applied.code).toBe(EXIT.ok);
    expect(applied.json()).toMatchObject({ ok: true, changed: true, issues: [] });

    const described = (await run(['describe', file, '--json'], dir)).json();
    expect(described.elements.map((e: { id: string }) => e.id)).toEqual(['pedido', 'pago']);
    expect(described.relations[0]).toEqual({
      id: 'pedido-genera-pago',
      kind: 'association',
      from: 'pedido',
      to: 'pago',
      label: 'genera',
    });

    expect((await run(['validate', file], dir)).code).toBe(EXIT.ok);
    const rendered = await run(['render', file, '--format', 'png', '--scale', '1', '--json'], dir);
    expect(rendered.json()).toMatchObject({ ok: true, format: 'png', out: 'docs/pagos.png' });
  });

  it('rejects a bad batch, leaves the file alone and explains the fix', async () => {
    const dir = tmp();
    await run(['new', 'a.diagram.yaml', '--type', 'class', '--title', 'A'], dir);
    await run(
      [
        'ops',
        'a.diagram.yaml',
        '--ops',
        '{"op":"addElement","element":{"id":"producto","kind":"class","name":"Producto"}}',
      ],
      dir,
    );
    const before = readFileSync(join(dir, 'a.diagram.yaml'), 'utf8');
    const bad = await run(
      [
        'ops',
        'a.diagram.yaml',
        '--ops',
        '[{"op":"addRelation","relation":{"id":"r","kind":"association","from":"producto","to":"prodcto"}}]',
      ],
      dir,
    );
    expect(bad.code).toBe(EXIT.diagramErrors);
    expect(bad.stderr).toContain("Did you mean 'producto'?");
    expect(bad.stderr).toContain('Nothing was changed.');
    expect(readFileSync(join(dir, 'a.diagram.yaml'), 'utf8')).toBe(before);
  });

  it('reads operations from a file or from standard input', async () => {
    const dir = tmp();
    await run(['new', 'f.diagram.yaml', '--type', 'flowchart', '--title', 'Flujo'], dir);
    writeFileSync(
      join(dir, 'ops.json'),
      '[{"op":"addElement","element":{"id":"inicio","kind":"start","name":"Inicio"}}]',
    );
    expect((await run(['ops', 'f.diagram.yaml', '--ops', '@ops.json'], dir)).code).toBe(EXIT.ok);
    // A file written by PowerShell starts with a byte-order mark; that must work too.
    const bom = String.fromCharCode(0xfeff);
    writeFileSync(join(dir, 'bom.json'), `${bom}[{"op":"setMeta","changes":{"title":"Con BOM"}}]`);
    expect((await run(['ops', 'f.diagram.yaml', '--ops', '@bom.json'], dir)).code).toBe(EXIT.ok);
    const stdin = '[{"op":"addElement","element":{"id":"fin","kind":"end","name":"Fin"}}]';
    expect((await run(['ops', 'f.diagram.yaml', '--ops', '@-'], dir, stdin)).code).toBe(EXIT.ok);
    const doc = readDiagram(readFileSync(join(dir, 'f.diagram.yaml'), 'utf8')).doc!;
    expect(doc.elements.map((e) => e.id)).toEqual(['inicio', 'fin']);
  });

  it('a dry run checks without writing', async () => {
    const dir = tmp();
    await run(['new', 'd.diagram.yaml', '--type', 'flowchart', '--title', 'D'], dir);
    const before = readFileSync(join(dir, 'd.diagram.yaml'), 'utf8');
    const result = await run(
      [
        'ops',
        'd.diagram.yaml',
        '--dry-run',
        '--json',
        '--ops',
        '[{"op":"setMeta","changes":{"title":"E"}}]',
      ],
      dir,
    );
    expect(result.json()).toMatchObject({ ok: true, changed: false, summary: { title: 'E' } });
    expect(readFileSync(join(dir, 'd.diagram.yaml'), 'utf8')).toBe(before);
  });

  it('says exactly how to fix common mistakes', async () => {
    const dir = tmp();
    const notJson = await run(['ops', 'x.diagram.yaml', '--ops', '[{op:1}]'], dir);
    expect(notJson.code).toBe(EXIT.failure);
    expect(notJson.stderr).toMatch(/not valid JSON[\s\S]*fix: Pass a JSON array/);

    await run(['new', 'x.diagram.yaml', '--type', 'class', '--title', 'X'], dir);
    const again = await run(['new', 'x.diagram.yaml', '--type', 'class', '--title', 'X'], dir);
    expect(again.stderr).toMatch(/already exists[\s\S]*--force/);

    const wrongName = await run(['new', 'x.yaml', '--type', 'class', '--title', 'X'], dir);
    expect(wrongName.stderr).toContain('x.diagram.yaml');

    const missing = await run(['describe', 'nada.diagram.yaml'], dir);
    expect(missing.code).toBe(EXIT.failure);
    expect(missing.stderr).toContain('fix:');
  });
});
