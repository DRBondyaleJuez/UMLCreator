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

/** One shared ELK instance; creating it is slow, reusing it is safe. */
export function elk(): ElkApi {
  instance ??= new Elk();
  return instance;
}
