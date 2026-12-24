// One measure in a process of its own: the job comes as JSON in the first
// argument, the result goes out as JSON.
import { performance } from 'node:perf_hooks';
import { fitGroup } from '../../src/engine/insert.js';
import { planEvening, solve } from '../../src/engine/plan.js';
import { checkEvening } from '../../src/evening/check.js';
import { inputOf, probes, randomQuestions } from './cases.mjs';

const WARM_RUNS = 3;

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const medians = (runs) => Object.fromEntries(Object.keys(runs[0]).map((k) => [k, median(runs.map((r) => r[k]))]));

/** A stopwatch: milliseconds of CPU (all threads of the process) and of wall since now. */
function watch() {
  const cpu = process.cpuUsage();
  const wall = performance.now();
  return () => {
    const used = process.cpuUsage(cpu);
    return { cpu: (used.user + used.system) / 1000, wall: performance.now() - wall };
  };
}

const warningsOf = (tables, reservations, { env, sim, limits }) =>
  checkEvening(tables, reservations, env, sim, limits).warnings;

/** One whole planning, timed to the first plan and to the end. */
function planOnce(job) {
  const input = inputOf(job.evening, job.work);
  const elapsed = watch();
  const run = planEvening(input);
  let first = null;
  let firstTime = null;
  for (;;) {
    const { value, done } = run.next();
    if (value && !first) {
      first = value;
      firstTime = elapsed();
    }
    if (done) return { input, first, best: value, firstTime, finalTime: elapsed() };
  }
}

function plan(job) {
  const runs = Array.from({ length: 1 + WARM_RUNS }, () => planOnce(job));
  const [{ input, best }, ...warm] = runs;
  const warnings = new Set(
    runs.flatMap((r) => [r.first, r.best]).flatMap((p) => warningsOf(p.tables, input.reservations, input)),
  );
  return {
    people: best.people,
    total: input.reservations.reduce((s, r) => s + r.p, 0),
    missing: best.missing.length,
    moves: best.moves.length,
    warnings: [...warnings],
    stable: warm.every((r) => JSON.stringify(r.best) === JSON.stringify(best)),
    first: { cold: runs[0].firstTime, warm: medians(warm.map((r) => r.firstTime)) },
    final: { cold: runs[0].finalTime, warm: medians(warm.map((r) => r.finalTime)) },
  };
}

/** The plan already made that fitGroup is asked about. */
function planned(job) {
  const input = inputOf(job.evening, job.work);
  return { input, tables: solve(input).best.tables };
}

function ask({ input, tables }, question) {
  const elapsed = watch();
  const answer = fitGroup(tables, question, input);
  return { answer, time: elapsed() };
}

const warningsAfter = ({ input }, question, answer) =>
  answer.tables ? warningsOf(answer.tables, [...input.reservations, question], input) : [];

/** The smallest group that fits and the smallest that does not. */
function pick(job) {
  const made = planned(job);
  const found = {};
  for (const question of probes()) {
    const key = ask(made, question).answer.tables ? 'fits' : 'refused';
    found[key] ??= question;
    if (found.fits && found.refused) break;
  }
  return found;
}

function fit(job) {
  const made = planned(job);
  const runs = Array.from({ length: 1 + WARM_RUNS }, () => ask(made, job.question));
  const [{ answer, time }, ...warm] = runs;
  return {
    fits: !!answer.tables,
    warnings: warningsAfter(made, job.question, answer),
    cold: time,
    warm: medians(warm.map((r) => r.time)),
  };
}

function random(job) {
  const made = planned(job);
  const warnings = new Set();
  let yes = 0;
  let worst = null;
  for (const question of randomQuestions(job.count)) {
    const runs = Array.from({ length: WARM_RUNS }, () => ask(made, question));
    const { answer } = runs[0];
    if (answer.tables) yes++;
    warningsAfter(made, question, answer).forEach((w) => warnings.add(w));
    const time = medians(runs.map((r) => r.time));
    if (!worst || time.cpu > worst.time.cpu) worst = { time, p: question.p, t: question.t, d: question.d };
  }
  return { yes, worst, warnings: [...warnings] };
}

const job = JSON.parse(process.argv[2]);
process.stdout.write(JSON.stringify({ plan, pick, fit, random }[job.type](job)));
