// `pnpm --filter @diagram/mcp-server app`: regenerate src/appView.generated.ts after editing
// app/*.ts or the embed viewer.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { APP_OUTPUT, appModule, bundleApp } from './bundleApp.js';

const script = await bundleApp();
writeFileSync(APP_OUTPUT, appModule(script));
console.log(`Wrote ${fileURLToPath(APP_OUTPUT)} (${Math.round(script.length / 1024)} KB)`);
