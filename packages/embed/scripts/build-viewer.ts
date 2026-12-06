// `pnpm viewer`: regenerate src/viewerRuntime.generated.ts after editing browser/viewer.ts.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { VIEWER_OUTPUT, VIEWER_SOURCE, viewerModule } from './compileViewer.js';

writeFileSync(VIEWER_OUTPUT, viewerModule(readFileSync(VIEWER_SOURCE, 'utf8')));
console.log(`Wrote ${fileURLToPath(VIEWER_OUTPUT)}`);
