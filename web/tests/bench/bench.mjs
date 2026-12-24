// Benchmark of the evening engine, one process per measure.
// Usage: npm run bench -- [--jobs N] [--work N] [--sweep] [--quick]
//   --jobs N   processes at once, 2 by default
//   --work N   amount of work of the search instead of DEFAULT_WORK
//   --sweep    people left out and CPU for several amounts of work, instead of the thresholds
//   --quick    few evenings and questions, to check the script itself
// Exit code 1 when a threshold is missed, 2 when the benchmark cannot run.
import { execFile } from 'node:child_process';
import { availableParallelism, loadavg } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { DEFAULT_WORK } from '../../src/engine/plan.js';
import { FIT_EVENINGS, sweepEvenings, tableEvenings } from './cases.mjs';
import { PHONE, columns, fitTables, ms, planTables } from './report.mjs';

const CHILD = fileURLToPath(new URL('./child.mjs', import.meta.url));
const SWEEP = [300000, 500000, 800000, 1200000, 2000000, 3000000];
const QUESTIONS = 60;

const run = promisify(execFile);
const child = async (job) => JSON.parse((await run(process.execPath, [CHILD, JSON.stringify(job)])).stdout);

/** fn over the items, at most `jobs` at once, results in the order of the items. */
async function pool(items, jobs, fn) {
  const out = [];
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: jobs }, worker));
  return out;
}

function options() {
  const { values } = parseArgs({
    options: {
      jobs: { type: 'string', default: '2' },
      work: { type: 'string' },
      sweep: { type: 'boolean', default: false },
      quick: { type: 'boolean', default: false },
    },
  });
  const jobs = Number(values.jobs);
  const work = values.work === undefined ? undefined : Number(values.work);
  if (!Number.isInteger(jobs) || jobs < 1) throw new Error('--jobs needs a whole number, at least 1');
  if (work !== undefined && !(work >= 0)) throw new Error('--work needs a number, 0 or more');
  return { ...values, jobs, work };
}

/** Runs one kind of job for every item and tells how far it is. */
function measure(label, items, jobs, job) {
  let done = 0;
  return pool(items, jobs, async (item) => {
    const result = await child(job(item));
    process.stderr.write(`${label} ${++done}/${items.length}\n`);
    return { ...item, result };
  });
}

async function thresholds({ jobs, work, quick }, missed) {
  const evenings = tableEvenings(quick).map((evening) => ({ evening }));
  const plans = await measure('plan', evenings, jobs, ({ evening }) => ({ type: 'plan', evening, work }));

  const asked = FIT_EVENINGS.map((evening) => ({ evening }));
  const picked = await measure('pick', asked, jobs, ({ evening }) => ({ type: 'pick', evening, work }));
  const questions = picked.flatMap(({ evening, result }) =>
    ['fits', 'refused'].map((key) => ({
      evening,
      expected: key === 'fits' ? 'fits' : 'does not fit',
      question: result[key],
    })),
  );
  const found = await measure(
    'fit',
    questions.filter((q) => q.question),
    jobs,
    ({ evening, question }) => ({ type: 'fit', evening, question, work }),
  );
  const fits = questions.map((q) => found.find((f) => f.question === q.question) ?? q);

  const count = quick ? 10 : QUESTIONS;
  const randoms = await measure(
    'random',
    asked.map((a) => ({ ...a, count })),
    jobs,
    ({ evening }) => ({ type: 'random', evening, work, count }),
  );
  return [...planTables(plans, missed), '', ...fitTables(fits, randoms, missed)];
}

async function sweep({ jobs, work, quick }, missed) {
  const amounts = work !== undefined ? [work] : quick ? [200000, 300000] : SWEEP;
  const evenings = sweepEvenings(quick).map((evening) => ({ evening }));
  const rows = [
    ['work', 'left full', 'left reuse', 'left total', 'cpu mean', 'phone', 'cpu worst', 'phone', 'worst evening'],
  ];
  for (const amount of amounts) {
    const plans = await measure(`work ${amount},`, evenings, jobs, ({ evening }) => ({
      type: 'plan',
      evening,
      work: amount,
    }));
    const left = (kind) =>
      plans.filter((p) => p.evening.kind === kind).reduce((s, p) => s + p.result.total - p.result.people, 0);
    const cpu = plans.map((p) => p.result.final.warm.cpu);
    const mean = cpu.reduce((s, x) => s + x, 0) / cpu.length;
    const worst = Math.max(...cpu);
    for (const { evening, result } of plans) {
      if (result.warnings.length) missed.push(`${evening.name}, work ${amount}: ${result.warnings.join('; ')}`);
    }
    rows.push([
      amount,
      left('full'),
      left('reuse'),
      left('full') + left('reuse'),
      ms(mean),
      ms(mean * PHONE),
      ms(worst),
      ms(worst * PHONE),
      plans[cpu.indexOf(worst)].evening.name,
    ]);
  }
  const full = evenings.filter((e) => e.evening.kind === 'full').length;
  return [
    `SWEEP: people left out, total of ${full} full and ${evenings.length - full} reuse evenings;`,
    'CPU ms of the final plan, warm median of each evening',
    ...columns(rows),
  ];
}

try {
  const opts = options();
  const cores = availableParallelism();
  const before = loadavg()[0];
  const missed = [];
  const body = await (opts.sweep ? sweep : thresholds)(opts, missed);
  const after = loadavg()[0];

  const warning =
    Math.max(before, after) > cores / 2
      ? [`*** WARNING: load above ${cores / 2} (half of ${cores} cores): the times are NOT reliable ***`]
      : [];
  console.log(
    [
      ...warning,
      `Load average: ${before.toFixed(1)} at the start, ${after.toFixed(1)} at the end, ${cores} cores`,
      `Node ${process.version}, ${opts.jobs} processes at once${opts.quick ? ', QUICK run: not a measure' : ''}`,
      ...(opts.sweep ? [] : [`Work: ${opts.work ?? `${DEFAULT_WORK} (DEFAULT_WORK)`}`]),
      `Warm: median of 3 runs after the first one; cold: the first run; phone: here times ${PHONE}`,
      '',
      ...body,
      '',
      ...(missed.length
        ? [`MISSED (${missed.length}):`, ...missed.map((m) => `- ${m}`)]
        : [opts.sweep ? 'No warnings from checkEvening.' : 'All thresholds met.']),
      ...warning,
    ].join('\n'),
  );
  process.exitCode = missed.length ? 1 : 0;
} catch (error) {
  console.error(`Benchmark failed: ${error.stderr || error.message}`);
  process.exitCode = 2;
}
