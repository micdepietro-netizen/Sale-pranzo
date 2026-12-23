// Esegue i test della pagina misurando quanto codice dell'interfaccia
// eseguono, e fallisce sotto la soglia minima.
// Uso: node web/tests/ui-coverage.mjs [soglia percentuale delle righe]
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { CoverageReport } = require('monocart-coverage-reports');
const { options } = require('./coverage.cjs');

const minimum = Number(process.argv[2] || 0);
const env = { ...process.env, COVERAGE: '1' };
const run = (args) => {
  const r = spawnSync(process.execPath, args, { stdio: 'inherit', env });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

rmSync(options.outputDir, { recursive: true, force: true });
run(['web/build.mjs']);
run(['--test', '--test-concurrency=1', 'web/tests/e2e/*.test.js']);
const result = await new CoverageReport({ ...options, reports: ['console-details', 'lcovonly'] }).generate();
const lines = result.summary.lines.pct;
console.log(`Righe dell'interfaccia eseguite: ${lines}% (minimo ${minimum}%)`);
if (lines < minimum) process.exit(1);
