import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyOpsToFile, createDiagram } from './agent.js';
import { EXIT, runCli } from './cli.js';
import { skillSourcePath } from './skill.js';

const skill = readFileSync(skillSourcePath(), 'utf8');

/** The JSON code blocks under a heading of SKILL.md. */
function jsonBlocksUnder(heading: string): unknown[] {
  const start = skill.indexOf(heading);
  const end = skill.indexOf('\n## ', start + heading.length);
  const section = skill.slice(start, end === -1 ? undefined : end);
  return [...section.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]!));
}

describe('the Claude Code skill', () => {
  it('has the frontmatter Claude Code needs', () => {
    const front = /^---\n([\s\S]*?)\n---\n/.exec(skill)?.[1] ?? '';
    expect(front).toMatch(/^name: diagram-studio$/m);
    expect(front).toMatch(/^description: .*diagram.*Use when/m);
  });

  it('documents every operation and every command', () => {
    for (const op of [
      'addElement',
      'updateRelation',
      'renameElement',
      'setStyle',
      'addStep',
      'pin',
    ]) {
      expect(skill).toContain(op);
    }
    for (const command of ['types', 'schema', 'new', 'ops', 'describe', 'validate', 'render']) {
      expect(skill).toContain(`dstudio ${command}`);
    }
  });

  it('worked example 1 builds a valid class diagram', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'skill-')), 'pedidos.diagram.yaml');
    await createDiagram(file, { type: 'class', title: 'Tienda – pedidos' });
    const [ops] = jsonBlocksUnder('## Worked example 1');
    const result = await applyOpsToFile(file, ops);
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.summary.elements).toHaveLength(4);
  });

  it('worked example 2 gives the warning the skill describes, and the fix clears it', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'skill-')), 'devolucion.diagram.yaml');
    await createDiagram(file, { type: 'flowchart', title: 'Devoluciones' });
    const [ops] = jsonBlocksUnder('## Worked example 2');
    const first = await applyOpsToFile(file, ops);
    expect(first.ok).toBe(true);
    expect(first.issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        path: 'relations[4].label',
        message: expect.stringContaining("flow 'f5' leaves decision 'buen-estado'"),
      }),
    ]);
    const fixed = await applyOpsToFile(file, [
      { op: 'updateRelation', id: 'f5', changes: { label: 'No' } },
    ]);
    expect(fixed.issues).toEqual([]);
  });

  it('installs into a project with the command that runs dstudio here', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'project-'));
    const io = { cwd: dir, stdout: () => undefined, stderr: () => undefined };
    expect(await runCli(['install-skill'], io)).toBe(EXIT.ok);
    const installed = readFileSync(join(dir, '.claude/skills/diagram-studio/SKILL.md'), 'utf8');
    expect(installed.startsWith(skill.trimEnd())).toBe(true);
    expect(installed).toMatch(
      /## Running dstudio on this machine[\s\S]*node ".*packages\/cli\/dist\/bin\.js"/,
    );
    expect(await runCli(['install-skill'], io)).toBe(EXIT.failure); // exists: needs --force
    expect(await runCli(['install-skill', '--force'], io)).toBe(EXIT.ok);
  });
});
