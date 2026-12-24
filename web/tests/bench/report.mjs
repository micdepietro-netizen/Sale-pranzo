// The tables of the benchmark as plain text, and the thresholds they miss.

/** The reference phone against this computer. */
export const PHONE = 5;
const LIMIT = { first: 200, final: 600, fit: 200 };

export const ms = (x) => x.toFixed(x < 10 ? 1 : 0);

/** Columns of text: the first aligned left, the others right. */
export function columns(rows) {
  const width = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length)));
  return rows.map((r) => r.map((c, i) => (i ? String(c).padStart(width[i]) : String(c).padEnd(width[i]))).join('  '));
}

const TIMES = ['warm cpu', 'phone', 'cold cpu', 'phone', 'warm wall', 'phone', 'cold wall', 'phone'];
const times = ({ warm, cold }) => [warm.cpu, cold.cpu, warm.wall, cold.wall].flatMap((x) => [ms(x), ms(x * PHONE)]);

/** Misses of one group of answers of fitGroup or one evening. */
function over(missed, what, time, limit) {
  if (time > limit) missed.push(`${what}: ${ms(time)} ms of warm CPU, at most ${limit}`);
}

/** @param {{evening:object,result:object}[]} plans */
export function planTables(plans, missed) {
  const rows = [['evening', 'seated', 'of', 'required', 'groups out', 'moves', 'warnings']];
  for (const { evening, result: r } of plans) {
    const { name, kind, atLeast, mostLeft } = evening;
    let required = '';
    if (atLeast !== undefined) {
      required = `seated >= ${atLeast}`;
      if (r.people < atLeast) missed.push(`${name}: ${r.people} people seated, at least ${atLeast}`);
    } else if (mostLeft !== undefined) {
      required = `left <= ${mostLeft}`;
      const left = r.total - r.people;
      if (left > mostLeft) missed.push(`${name}: ${left} people left out, at most ${mostLeft}`);
    } else if (kind === 'reuse') {
      required = 'everyone';
      if (r.missing) missed.push(`${name}: ${r.missing} groups without a table`);
    }
    if (r.warnings.length) missed.push(`${name}: warnings from checkEvening: ${r.warnings.join('; ')}`);
    if (!r.stable) missed.push(`${name}: the plan differs between runs of the same input`);
    over(missed, `${name}, first plan`, r.first.warm.cpu, LIMIT.first);
    over(missed, `${name}, final plan`, r.final.warm.cpu, LIMIT.final);
    rows.push([name, r.people, r.total, required, r.missing, r.moves, r.warnings.length]);
  }
  const out = ['RESULTS', ...columns(rows)];
  const reuse = plans.filter((p) => p.evening.kind === 'reuse');
  if (reuse.length) {
    const done = reuse.filter((p) => !p.result.missing).length;
    out.push(`Reuse evenings with everyone seated: ${done} of ${reuse.length}`);
  }
  for (const [key, title] of [
    ['first', `FIRST PLAN, ms (at most ${LIMIT.first} warm CPU here)`],
    ['final', `FINAL PLAN, ms (at most ${LIMIT.final} warm CPU here)`],
  ]) {
    const body = plans.map(({ evening, result }) => [evening.name, ...times(result[key])]);
    out.push('', title, ...columns([['evening', ...TIMES], ...body]));
  }
  return out;
}

export function fitTables(fits, randoms, missed) {
  const rows = [['plan', 'question', 'answer', ...TIMES]];
  for (const { evening, expected, question: q, result: r } of fits) {
    const name = `${evening.name}, ${expected}`;
    if (!r) {
      missed.push(`fitGroup ${name}: no such question found, not measured`);
      continue;
    }
    if (r.fits !== (expected === 'fits')) missed.push(`fitGroup ${name}: the answer changed between processes`);
    if (r.warnings.length) missed.push(`fitGroup ${name}: warnings: ${r.warnings.join('; ')}`);
    over(missed, `fitGroup ${name}`, r.warm.cpu, LIMIT.fit);
    rows.push([evening.name, `${q.p} at ${q.t}`, r.fits ? 'fits' : 'no', ...times(r)]);
  }
  const worst = [['plan', 'fit', 'worst question', 'warm cpu', 'phone', 'warm wall', 'phone']];
  for (const { evening, count, result: r } of randoms) {
    const { time, p, t, d } = r.worst;
    if (r.warnings.length) missed.push(`fitGroup random on ${evening.name}: warnings: ${r.warnings.join('; ')}`);
    over(missed, `fitGroup worst random question on ${evening.name}`, time.cpu, LIMIT.fit);
    const cells = [time.cpu, time.wall].flatMap((x) => [ms(x), ms(x * PHONE)]);
    worst.push([evening.name, `${r.yes}/${count}`, `${p} at ${t} for ${d} min`, ...cells]);
  }
  return [
    `FITGROUP, ms (at most ${LIMIT.fit} warm CPU here); cold is the first question after planning`,
    ...columns(rows),
    '',
    'FITGROUP, worst of the random questions (median of 3 for each question)',
    ...columns(worst),
  ];
}
