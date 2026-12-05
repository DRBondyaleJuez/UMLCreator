import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COMMENT_MARKER,
  diffComment,
  findDiagrams,
  parseNameStatus,
  renderChanges,
  renderFiles,
} from './ci.js';
import { EXIT, runCli, type CliIo } from './cli.js';

const examples = new URL('../../../examples/', import.meta.url);
const example = (name: string) => readFileSync(new URL(name, examples), 'utf8');
const CLASS = example('class-tienda-pedidos.diagram.yaml');
const FLOW = example('flowchart-devolucion.diagram.yaml');

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dstudio-ci-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
  git('init', '-q');
  git('config', 'user.email', 'ci@example.com');
  git('config', 'user.name', 'CI');
  git('config', 'core.autocrlf', 'false');
  mkdirSync(join(dir, 'docs'));
  writeFileSync(join(dir, 'docs/tienda.diagram.yaml'), CLASS);
  writeFileSync(join(dir, 'flujo.diagram.yaml'), FLOW);
  writeFileSync(join(dir, 'README.md'), '# hola\n');
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  return dir;
}

describe('parseNameStatus', () => {
  it('keeps diagram files, with renames', () => {
    const output = [
      'M\tdocs/a.diagram.yaml',
      'A\tb.diagram.yaml',
      'D\tc.diagram.yml',
      'R087\told/d.diagram.yaml\tnew/d.diagram.yaml',
      'M\tREADME.md',
      '',
    ].join('\n');
    expect(parseNameStatus(output)).toEqual([
      { status: 'added', path: 'b.diagram.yaml' },
      { status: 'deleted', path: 'c.diagram.yml' },
      { status: 'modified', path: 'docs/a.diagram.yaml' },
      { status: 'renamed', path: 'new/d.diagram.yaml', oldPath: 'old/d.diagram.yaml' },
    ]);
  });
});

describe('diffComment', () => {
  it('shows before and after side by side, and says what could not be drawn', () => {
    const comment = diffComment(
      [
        {
          status: 'modified',
          path: 'a.diagram.yaml',
          before: { image: 'x/a.before.png' },
          after: { image: 'x/a.after.png' },
        },
        { status: 'added', path: 'b.diagram.yaml', before: {}, after: { problem: 'bad | line' } },
      ],
      (image) => `https://img/${image}`,
      { commit: 'abcdef1234' },
    );
    expect(comment.startsWith(COMMENT_MARKER)).toBe(true);
    expect(comment).toContain('### Diagram changes (2)');
    expect(comment).toContain('<img src="https://img/x/a.before.png"');
    expect(comment).toContain('| _new_ | ⚠️ not drawn: bad \\| line |');
    expect(comment).toContain('for abcdef1');
  });
});

describe('ci render and diff', () => {
  it('finds and draws every diagram, mirroring folders', async () => {
    const dir = repo();
    expect(await findDiagrams(dir, [])).toEqual(['docs/tienda.diagram.yaml', 'flujo.diagram.yaml']);
    const results = await renderFiles(dir, await findDiagrams(dir, ['docs']), 'out');
    expect(results).toMatchObject([
      { file: 'docs/tienda.diagram.yaml', ok: true, out: 'out/docs/tienda.svg' },
    ]);
    expect(readFileSync(join(dir, 'out/docs/tienda.svg'), 'utf8')).toContain('>ItemPedido</text>');
    rmSync(dir, { recursive: true, force: true });
  });

  it('draws before and after of changed diagrams against the base commit', async () => {
    const dir = repo();
    writeFileSync(
      join(dir, 'docs/tienda.diagram.yaml'),
      CLASS.replace('name: Cliente', 'name: Comprador'),
    );
    rmSync(join(dir, 'flujo.diagram.yaml'));
    writeFileSync(join(dir, 'nuevo.diagram.yaml'), 'version: 1\nid: roto\n');
    writeFileSync(join(dir, 'README.md'), '# otro\n');

    const changes = await renderChanges(dir, 'HEAD', 'diff');
    expect(changes.map((c) => [c.status, c.path])).toEqual([
      ['modified', 'docs/tienda.diagram.yaml'],
      ['deleted', 'flujo.diagram.yaml'],
    ]);
    const [modified, deleted] = changes;
    expect(modified!.before.image).toBe('diff/docs__tienda.before.png');
    expect(existsSync(join(dir, 'diff/docs__tienda.after.png'))).toBe(true);
    expect(deleted).toMatchObject({ before: { image: 'diff/flujo.before.png' }, after: {} });

    // Untracked files count once added to the index, as in a pull request checkout.
    execFileSync('git', ['add', '.'], { cwd: dir });
    const staged = await renderChanges(dir, 'HEAD', 'diff2');
    expect(staged.find((c) => c.path === 'nuevo.diagram.yaml')).toMatchObject({
      status: 'added',
      after: { problem: expect.any(String) },
    });
    rmSync(dir, { recursive: true, force: true });
  });

  it('runs from the command line', async () => {
    const dir = repo();
    let stdout = '';
    const io: CliIo = { cwd: dir, stdout: (t) => (stdout += t), stderr: () => {} };
    expect(await runCli(['ci', 'render', '--out', 'img'], io)).toBe(EXIT.ok);
    expect(stdout).toContain('2 diagrams found, 2 drawn into img, 0 with errors');

    writeFileSync(
      join(dir, 'flujo.diagram.yaml'),
      FLOW.replace(/^title: .*$/m, 'title: Otro título'),
    );
    stdout = '';
    const code = await runCli(
      ['ci', 'diff', '--base', 'HEAD', '--out', 'pr', '--image-url', 'https://x.org/pr-1/'],
      io,
    );
    expect(code).toBe(EXIT.ok);
    expect(stdout).toContain('modified: flujo.diagram.yaml');
    const comment = readFileSync(join(dir, 'pr/comment.md'), 'utf8');
    expect(comment).toContain('<img src="https://x.org/pr-1/flujo.after.png"');

    expect(await runCli(['ci', 'diff', '--base', 'no-such-ref'], io)).toBe(EXIT.failure);
    rmSync(dir, { recursive: true, force: true });
  });
});
