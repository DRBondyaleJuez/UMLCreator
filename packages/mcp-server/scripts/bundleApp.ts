/**
 * Bundles app/view.ts (the MCP App view) and the ext-apps client into one script, which the
 * ui:// resource inlines: MCP Apps hosts show a single HTML file and load nothing else.
 */
import { build } from 'esbuild';

export const APP_SOURCE = new URL('../app/view.ts', import.meta.url);
export const APP_OUTPUT = new URL('../src/appView.generated.ts', import.meta.url);

export async function bundleApp(): Promise<string> {
  const result = await build({
    entryPoints: [decodeURIComponent(APP_SOURCE.pathname).replace(/^\/([A-Za-z]:)/, '$1')],
    bundle: true,
    format: 'iife',
    target: 'es2022',
    minify: true,
    legalComments: 'none',
    charset: 'utf8',
    write: false,
    logLevel: 'silent',
  });
  return result.outputFiles[0]!.text.trim();
}

export function appModule(script: string): string {
  return [
    '// Generated from app/view.ts by `pnpm --filter @diagram/mcp-server app`. Do not edit by hand.',
    `export const APP_VIEW_SCRIPT = ${JSON.stringify(script)};`,
    '',
  ].join('\n');
}
