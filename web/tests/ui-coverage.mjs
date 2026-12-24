// Esegue i test della pagina misurando quanto codice dell'interfaccia
// eseguono, e fallisce sotto la soglia minima.
// Uso: node web/tests/ui-coverage.mjs [soglia percentuale delle righe]
// In more than one part, each on its own machine:
//   node web/tests/ui-coverage.mjs --part 2/8            runs that part, two files at a time, and keeps what it measured
//   node web/tests/ui-coverage.mjs <minimum> --join dir  joins the parts found under dir and checks
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join, resolve } from 'node:path';
import { run } from 'node:test';
import { spec } from 'node:test/reporters';
import { finished } from 'node:stream/promises';
import { parseArgs } from 'node:util';
import { LANES, partOf } from './parts.mjs';
import { timeLine } from './times.mjs';

const require = createRequire(import.meta.url);
const { CoverageReport } = require('monocart-coverage-reports');
const { options } = require('./coverage.cjs');

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { part: { type: 'string' }, join: { type: 'string' } },
});
const minimum = Number(positionals[0] || 0);
const env = { ...process.env, COVERAGE: '1' };
const node = (args) => {
  const r = spawnSync(process.execPath, args, { stdio: 'inherit', env });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

/**
 * Runs the files of a part, started in the order given, and says how long each
 * took. The command line of node would sort them by name.
 */
async function together(files) {
  Object.assign(process.env, env);
  const tests = run({ files: files.map((f) => resolve(f)), concurrency: LANES });
  let failed = false;
  tests.on('test:fail', ({ todo }) => (failed ||= !todo));
  tests.on('test:summary', ({ file, duration_ms, success }) => {
    if (file) console.log(timeLine(basename(file), duration_ms / 1000));
    failed ||= !success;
  });
  const report = tests.compose(spec);
  report.pipe(process.stdout, { end: false });
  await finished(report);
  if (failed) process.exit(1);
}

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
  let files;
  if (values.part) {
    const [index, count] = values.part.split('/').map(Number);
    if (!(index >= 1 && index <= count)) throw new Error(`not a part: ${values.part}`);
    files = partOf('web/tests/e2e', index, count);
    console.log(`Part ${values.part}: ${files.join(' ')}`);
  }
  rmSync(options.outputDir, { recursive: true, force: true });
  node(['web/build.mjs']);
  if (files) {
    await together(files);
    await new CoverageReport({ ...options, reports: [['raw', { outputDir: 'raw', merge: true }]] }).generate();
  } else {
    node(['--test', '--test-concurrency=1', 'web/tests/e2e/*.test.js']);
    await report();
  }
}
