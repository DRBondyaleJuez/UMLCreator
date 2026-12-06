/**
 * Loads ELK (Eclipse Layout Kernel), the auto-layout engine, in a way that works in Node, in tests
 * and in the browser. The "bundled" build runs in the same thread, with no web worker to set up.
 */
import ElkModule from 'elkjs/lib/elk.bundled.js';
import type { ELK as ElkApi } from 'elkjs/lib/elk-api.js';

// elk.bundled.js sets `module.exports = ELK`, but its type declarations describe an ES module
// default export. Depending on the bundler, the constructor arrives either way; accept both.
type ElkConstructor = new () => ElkApi;
const moduleValue = ElkModule as unknown as ElkConstructor | { default: ElkConstructor };
const Elk: ElkConstructor = 'default' in moduleValue ? moduleValue.default : moduleValue;

let instance: ElkApi | undefined;

/**
 * elk.bundled.js loads its in-thread engine on first use and decides what it is from the globals:
 * `self` without `document` reads as "I am a web worker", and then it never hands out the
 * in-thread worker, so ELK fails with "_Worker is not a constructor". Cloudflare Workers (the
 * remote MCP server) and browser web workers look exactly like that. Showing ELK a `document`
 * while it loads keeps it on the in-thread path everywhere.
 */
function createElk(): ElkApi {
  const scope = globalThis as { document?: unknown; self?: unknown };
  const pretend = scope.document === undefined && scope.self !== undefined;
  if (pretend) scope.document = {};
  try {
    return new Elk();
  } finally {
    if (pretend) delete scope.document;
  }
}

/** One shared ELK instance; creating it is slow, reusing it is safe. */
export function elk(): ElkApi {
  instance ??= createElk();
  return instance;
}
