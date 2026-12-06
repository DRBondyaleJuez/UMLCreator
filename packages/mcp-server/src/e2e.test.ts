/**
 * End-to-end agent scenario (docs/agent-e2e.md): a scripted MCP client does what Claude does when
 * asked to "diagram this repo's packages": read the code, create a diagram, fill it in one batch,
 * recover from a rejected batch, render it, look at the result and fix one thing.
 *
 * It starts the real server as a separate process over stdio, from source (no build needed).
 */
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readDiagram } from '@diagram/core';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const require = createRequire(import.meta.url);

/** What the agent learns from reading the repo: each package and the packages it uses. */
function readPackages(): { name: string; folder: string; description: string; uses: string[] }[] {
  const packagesDir = join(repoRoot, 'packages');
  return readdirSync(packagesDir).map((folder) => {
    const manifest = JSON.parse(
      readFileSync(join(packagesDir, folder, 'package.json'), 'utf8'),
    ) as {
      name: string;
      description: string;
      dependencies?: Record<string, string>;
    };
    return {
      name: manifest.name,
      folder,
      description: manifest.description,
      uses: Object.keys(manifest.dependencies ?? {})
        .filter((dep) => dep.startsWith('@diagram/'))
        .map((dep) => dep.replace('@diagram/', '')),
    };
  });
}

describe('end-to-end agent scenario', () => {
  it('diagrams the monorepo packages through the MCP server', { timeout: 60_000 }, async () => {
    const workspace = mkdtempSync(join(tmpdir(), 'agent-e2e-'));
    const client = new Client({ name: 'scripted-agent', version: '1.0.0' });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [
          require.resolve('tsx/cli'),
          '--tsconfig',
          join(repoRoot, 'tsconfig.check.json'),
          join(repoRoot, 'packages/mcp-server/src/bin.ts'),
          '--root',
          workspace,
        ],
        stderr: 'pipe',
      }),
    );
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: args });
      const content = result.content as { type: string; text?: string; data?: string }[];
      return {
        isError: result.isError === true,
        content,
        text: content.find((c) => c.type === 'text')?.text ?? '',
      };
    };

    try {
      // 1. Learn the format.
      const types = JSON.parse((await call('list_types')).text) as {
        type: string;
        relationKinds: string[];
      }[];
      expect(types.find((t) => t.type === 'class')?.relationKinds).toContain('dependency');

      // 2. Read the code and create the diagram.
      const packages = readPackages();
      expect(packages.map((p) => p.folder).sort()).toEqual(
        ['cli', 'collab', 'core', 'embed', 'layout', 'mcp-server', 'render'].sort(),
      );
      const path = 'docs/diagrams/packages.diagram.yaml';
      const created = await call('create_diagram', {
        path,
        type: 'class',
        title: 'Diagram Studio – packages',
        description: 'The packages of the monorepo and which ones each depends on.',
      });
      expect(created.isError).toBe(false);

      // 3. One batch with everything; the agent mistypes one id.
      const elements = packages.map((p) => ({
        op: 'addElement',
        element: {
          id: p.folder,
          kind: 'class',
          name: p.name,
          stereotype: 'package',
          description: p.description,
        },
      }));
      const relations = packages.flatMap((p) =>
        p.uses.map((used) => ({
          op: 'addRelation',
          relation: {
            id: `${p.folder}-uses-${used}`,
            kind: 'dependency',
            from: p.folder,
            to: used,
          },
        })),
      );
      const typo = relations.find((r) => r.relation.to === 'core')!;
      const mistyped = [
        ...elements,
        ...relations.map((r) =>
          r === typo ? { ...r, relation: { ...r.relation, to: 'cor' } } : r,
        ),
      ];
      const rejected = await call('apply_ops', { path, ops: mistyped });
      expect(rejected.isError).toBe(true);
      expect(rejected.text).toContain("Did you mean 'core'?");

      // 4. Read the fix and send the corrected batch.
      const accepted = await call('apply_ops', { path, ops: [...elements, ...relations] });
      expect(accepted.isError).toBe(false);
      expect(JSON.parse(accepted.text)).toMatchObject({ ok: true, changed: true, issues: [] });

      // 5. Render and look at it: the image is there and every package box is drawn.
      const first = await call('render_png', { path });
      const image = first.content.find((c) => c.type === 'image');
      expect(image?.data?.length).toBeGreaterThan(1000);
      expect(first.text).toMatch(/7 elements, \d+ relations, 0 problems/);

      // 6. Fix one issue seen in the image: with a dozen dashed arrows the reader needs a legend,
      //    and the dependency chain reads better left to right.
      const fixed = await call('apply_ops', {
        path,
        ops: [
          { op: 'setStyle', changes: { legend: true } },
          { op: 'setLayout', changes: { direction: 'right' } },
        ],
      });
      expect(fixed.isError).toBe(false);
      expect((await call('render_png', { path })).isError).toBe(false);

      // 7. The final file is valid and contains the 7 packages.
      const validation = JSON.parse((await call('validate', { path })).text) as {
        ok: boolean;
        issues: unknown[];
      };
      expect(validation).toEqual({ path, ok: true, issues: [] });
      const result = readDiagram(readFileSync(join(workspace, path), 'utf8'));
      expect(result.ok).toBe(true);
      expect(result.issues).toEqual([]);
      expect(result.doc!.elements.map((e) => e.name).sort()).toEqual(
        packages.map((p) => p.name).sort(),
      );
      expect(result.doc!.relations.length).toBe(relations.length);
      expect(result.doc!.style).toEqual({ legend: true });
    } finally {
      await client.close();
    }
  });
});
