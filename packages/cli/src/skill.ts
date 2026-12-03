/**
 * `dstudio install-skill`: copies the Claude Code skill (skills/diagram-studio/SKILL.md) into a
 * project, so Claude Code in that project knows how to make diagrams. A skill is a folder with a
 * SKILL.md file; Claude Code reads its description and loads it when a task matches.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AgentError } from './agent.js';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

export const SKILL_NAME = 'diagram-studio';

export function skillSourcePath(): string {
  return join(repoRoot, 'skills', SKILL_NAME, 'SKILL.md');
}

/** How to run dstudio from any folder on this machine: the built CLI, by absolute path. */
export function dstudioCommand(): string {
  const bin = join(repoRoot, 'packages', 'cli', 'dist', 'bin.js').replaceAll('\\', '/');
  return `node "${bin}"`;
}

export interface InstallResult {
  path: string;
  command: string;
  /** False when the built CLI is missing (run `pnpm build` in the Diagram Studio repo). */
  cliBuilt: boolean;
}

/** Writes `<dir>/diagram-studio/SKILL.md`, adding how to run dstudio on this machine. */
export async function installSkill(dir: string, { force = false } = {}): Promise<InstallResult> {
  let skill: string;
  try {
    skill = await readFile(skillSourcePath(), 'utf8');
  } catch {
    throw new AgentError(
      `The skill source is missing (${skillSourcePath()}).`,
      'Run this command from a Diagram Studio checkout.',
      'not-found',
    );
  }
  const path = resolve(dir, SKILL_NAME, 'SKILL.md');
  if (existsSync(path) && !force) {
    throw new AgentError(`'${path}' already exists.`, 'Pass --force to replace it.', 'exists');
  }
  const command = dstudioCommand();
  const local = [
    '',
    '## Running dstudio on this machine',
    '',
    `\`dstudio\` is not on the PATH here. Wherever this skill says \`dstudio\`, run:`,
    '',
    '```sh',
    `${command} <command> ...`,
    '```',
    '',
  ].join('\n');
  await mkdir(resolve(dir, SKILL_NAME), { recursive: true });
  await writeFile(path, `${skill.trimEnd()}\n${local}`);
  return {
    path,
    command,
    cliBuilt: existsSync(join(repoRoot, 'packages', 'cli', 'dist', 'bin.js')),
  };
}
