// The worker of the planner as text, for the bundles that include its client:
// the page is one file, so the worker goes inside and starts from a Blob.
import { fileURLToPath, URL } from 'node:url';
import { build } from 'esbuild';

const entry = fileURLToPath(new URL('./src/planner/worker.js', import.meta.url));

/** The define that puts the worker in a bundle that imports planner/client.js. */
export async function workerDefine({ minify = true } = {}) {
  const out = await build({
    entryPoints: [entry],
    bundle: true,
    minify,
    format: 'iife',
    target: 'es2022',
    legalComments: 'none',
    write: false,
  });
  return { __PLANNER_WORKER__: JSON.stringify(out.outputFiles[0].text.trim()) };
}
