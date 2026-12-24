// The coverage of the module tests when they run in parts, each on its own
// machine, with the same files and minimums as `npm run test:unit`.
//   node web/tests/unit-coverage.mjs --part 2/3   runs that part and keeps what it measured
//   node web/tests/unit-coverage.mjs --join dir   joins the parts found under dir and checks
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const require = createRequire(import.meta.url);
const { CoverageReport } = require('monocart-coverage-reports');

const MINIMUM = { lines: 95, branches: 90, functions: 90 };
const options = { name: 'Module coverage', outputDir: resolve('coverage', 'unit') };

/** Measured: web/src/**, without the interface, which the browser tests cover. */
function measured(url) {
  if (!url.startsWith('file:')) return false;
  const path = relative(process.cwd(), fileURLToPath(url)).split(sep).join('/');
  return path.startsWith('web/src/') && !path.startsWith('web/src/ui/');
}

async function part(shard) {
  const v8 = join(options.outputDir, 'v8');
  rmSync(options.outputDir, { recursive: true, force: true });
  const tests = spawnSync(process.execPath, ['--test', `--test-shard=${shard}`, 'web/test/**/*.test.js'], {
    stdio: 'inherit',
    env: { ...process.env, NODE_V8_COVERAGE: v8 },
  });
  if (tests.status !== 0) process.exit(tests.status ?? 1);
  // One file for each process that ran: only the measured code is kept.
  const report = new CoverageReport({ ...options, reports: [['raw', { outputDir: 'raw', merge: true }]] });
  for (const name of readdirSync(v8)) {
    const { result } = JSON.parse(readFileSync(join(v8, name), 'utf8'));
    const entries = result
      .filter((entry) => measured(entry.url))
      .map((entry) => {
        const path = fileURLToPath(entry.url);
        // The same file however it was imported.
        return { ...entry, url: pathToFileURL(path).href, source: readFileSync(path, 'utf8') };
      });
    if (entries.length) await report.add(entries);
  }
  await report.generate();
}

async function joined(dir) {
  const parts = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory());
  if (!parts.length) throw new Error(`no parts under ${dir}`);
  const inputDir = parts.map((d) => join(dir, d.name));
  const report = new CoverageReport({ ...options, inputDir, reports: ['console-details', 'lcovonly'] });
  const { summary, files } = await report.generate();
  // A line run even in part is a line run, as in `npm run test:unit`.
  const lines = files.flatMap((f) => Object.values(f.data.lines));
  const run = lines.filter((hits) => hits !== 0).length;
  const measured = { ...summary, lines: { pct: Math.floor((10000 * run) / lines.length) / 100 } };
  for (const [what, minimum] of Object.entries(MINIMUM)) {
    const { pct } = measured[what];
    console.log(`Covered ${what}: ${pct}% (minimum ${minimum}%)`);
    if (pct < minimum) process.exitCode = 1;
  }
}

const { values } = parseArgs({ options: { part: { type: 'string' }, join: { type: 'string' } } });
if (values.part) await part(values.part);
else if (values.join) await joined(values.join);
else throw new Error('use --part i/n or --join dir');
