// Esegue i test della pagina misurando quanto codice dell'interfaccia
// eseguono, e fallisce sotto la soglia minima.
// Uso: node web/tests/ui-coverage.mjs [soglia percentuale delle righe]
// In more than one part, each on its own machine:
//   node web/tests/ui-coverage.mjs --part 2/4            runs that part and keeps what it measured
//   node web/tests/ui-coverage.mjs <minimum> --join dir  joins the parts found under dir and checks
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { partOf } from './parts.mjs';

const require = createRequire(import.meta.url);
const { CoverageReport } = require('monocart-coverage-reports');
const { options } = require('./coverage.cjs');

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { part: { type: 'string' }, join: { type: 'string' } },
});
const minimum = Number(positionals[0] || 0);
const env = { ...process.env, COVERAGE: '1' };
const run = (args) => {
  const r = spawnSync(process.execPath, args, { stdio: 'inherit', env });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

/** Checks the measure against the minimum; inputDir: the parts to join, when there are. */
async function report(inputDir) {
  const reports = ['console-details', 'lcovonly'];
  const result = await new CoverageReport({ ...options, reports, ...(inputDir && { inputDir }) }).generate();
  const lines = result.summary.lines.pct;
  console.log(`Righe dell'interfaccia eseguite: ${lines}% (minimo ${minimum}%)`);
  if (lines < minimum) process.exit(1);
}

if (values.join) {
  const parts = readdirSync(values.join, { withFileTypes: true }).filter((d) => d.isDirectory());
  if (!parts.length) throw new Error(`no parts under ${values.join}`);
  await report(parts.map((d) => join(values.join, d.name)));
} else {
  let files = ['web/tests/e2e/*.test.js'];
  if (values.part) {
    const [index, count] = values.part.split('/').map(Number);
    if (!(index >= 1 && index <= count)) throw new Error(`not a part: ${values.part}`);
    files = partOf('web/tests/e2e', index, count);
    console.log(`Part ${values.part}: ${files.join(' ')}`);
  }
  rmSync(options.outputDir, { recursive: true, force: true });
  run(['web/build.mjs']);
  run(['--test', '--test-concurrency=1', ...files]);
  if (values.part)
    await new CoverageReport({ ...options, reports: [['raw', { outputDir: 'raw', merge: true }]] }).generate();
  else await report();
}
