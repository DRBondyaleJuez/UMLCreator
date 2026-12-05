/**
 * Turns browser/viewer.ts into the JavaScript that HTML exports inline. Type annotations are
 * stripped and nothing is bundled, which is why the viewer imports types only.
 */
import ts from 'typescript';

export const VIEWER_SOURCE = new URL('../browser/viewer.ts', import.meta.url);
export const VIEWER_OUTPUT = new URL('../src/viewerRuntime.generated.ts', import.meta.url);

export function compileViewer(source: string): string {
  return ts
    .transpileModule(source, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.ESNext,
        removeComments: true,
        newLine: ts.NewLineKind.LineFeed,
      },
    })
    .outputText.trim();
}

export function viewerModule(source: string): string {
  return [
    '// Generated from browser/viewer.ts by `pnpm viewer`. Do not edit by hand.',
    `export const VIEWER_RUNTIME = ${JSON.stringify(compileViewer(source))};`,
    '',
  ].join('\n');
}
