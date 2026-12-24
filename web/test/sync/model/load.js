// The real connection and session of one browser tab, bundled once and run as
// many times as there are tabs, each with its own globals. What only draws the
// plan is stubbed.
import * as esbuild from 'esbuild';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../../../src/', import.meta.url));

const ENTRY = `
export * from './ui/live/connection.js';
export { live, sharing } from './ui/live/state.js';
export { ctx, rebuildFloor } from './ui/context.js';
export * as view from './ui/view.js';
export * as words from './ui/live/words.js';
export { save } from './ui/storage.js';
export { restore } from './state/restore.js';
export { toDoc } from './sync/doc.js';
export { VERSION } from './state/defaults.js';
export { effect } from '@preact/signals';
`;

const STUBS = {
  'plan/floor.js': 'export const buildFloor = () => ({});',
  'checks/analyze.js': 'export const analyze = (tables) => ({ g: tables.map((t) => ({ id: t.id })) });',
  'sim/evening.js': 'export const simulate = () => ({});',
  'draw/overlay.js': "export const passageImage = () => '';",
};

/** Notes in the log of a run what reconcile refuses. */
const stubs = {
  name: 'stubs',
  setup(build) {
    build.onResolve({ filter: /\.js$/ }, ({ path, importer, resolveDir }) => {
      if (path === './merge.js' && importer.endsWith('session.js')) return { path: 'merge', namespace: 'spy' };
      const file = join(resolveDir, path).slice(src.length);
      const stub = Object.keys(STUBS).find((s) => file.endsWith(s));
      return stub ? { path: stub, namespace: 'stub' } : undefined;
    });
    build.onLoad({ filter: /.*/, namespace: 'stub' }, ({ path }) => ({ contents: STUBS[path], loader: 'js' }));
    build.onLoad({ filter: /.*/, namespace: 'spy' }, () => ({
      contents: `
        import { reconcile as real } from './sync/merge.js';
        export * from './sync/merge.js';
        export function reconcile(doc, ops) {
          const out = real(doc, ops);
          __refused(out.conflicts);
          __compared(doc, ops);
          return out;
        }`,
      loader: 'js',
      resolveDir: src,
    }));
  },
};

const GLOBALS = [
  'window',
  'document',
  'location',
  'localStorage',
  'BroadcastChannel',
  'EventSource',
  'fetch',
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'Date',
  'Math',
  '__refused',
  '__compared',
];

let factory;

/** A new tab: its modules, run with these globals. */
export async function loadTab(globals) {
  if (!factory) {
    const { outputFiles } = await esbuild.build({
      stdin: { contents: ENTRY, resolveDir: src, loader: 'js' },
      bundle: true,
      format: 'cjs',
      write: false,
      plugins: [stubs],
      logLevel: 'error',
    });
    factory = new Function('module', 'exports', ...GLOBALS, outputFiles[0].text);
  }
  const module = { exports: {} };
  factory(module, module.exports, ...GLOBALS.map((name) => globals[name]));
  return module.exports;
}
