// Moves a waiter has marked as done (`done: true` on a record with `s`): the
// table is in its place already, also before `s`. For a run the change it
// belongs to counts as made at the present minute, and the table stays where it
// is until its group has left; the output has the times of the input again.
import { movesBetween } from '../evening/moves.js';
import { presence } from '../evening/now.js';
import { standsAt } from '../evening/timeline.js';
import { modulesOf, placeKey } from '../tables/shape.js';

const corners = (t) => modulesOf(t).map(([x, y]) => `${x},${y}`);

const overlap = (a, b) =>
  modulesOf(a).some(([x, y]) => modulesOf(b).some(([u, v]) => Math.abs(x - u) < 80 && Math.abs(y - v) < 80));

/** The records that gave a module to `d`, and what they left behind: the change d was part of. */
function changeOf(tables, d, env) {
  const before = tables.filter((u) => standsAt(u, d.s - 1));
  const after = tables.filter((u) => standsAt(u, d.s));
  const own = new Set(corners(d));
  const from = new Set(
    movesBetween(before, after, [], env)
      .moves.filter((m) => own.has(String(m.to)))
      .map((m) => String(m.from)),
  );
  const sources = before.filter((u) => u.e === d.s && (overlap(u, d) || corners(u).some((c) => from.has(c))));
  const left = after.filter((u) => u !== d && u.s === d.s && sources.some((s) => overlap(u, s)));
  return { sources, left: [d, ...left] };
}

/**
 * @param {object} input as for planEvening
 * @param {object[]} tables the records to plan on
 * @returns {{tables:object[],restore:(list:object[])=>object[]}|null} null when
 *   there is nothing to do, also on records already prepared
 */
export function asDone(input, tables) {
  const marked = tables.filter((t) => t.done);
  if (!marked.length || tables.some((t) => t.was)) return null;
  const { sim, env } = input;
  const now = input.now ?? null;
  const byId = new Map(input.reservations.map((r) => [r.id, r]));
  const out = tables.map((t) => ({ ...t, was: {} }));
  const at = (t) => out[tables.indexOf(t)];
  for (const d of marked) {
    const r = byId.get(d.p);
    if (r && (now == null || presence(r, sim, now) !== 'gone') && !d.lock) {
      Object.assign(at(d), { lock: true });
      at(d).was.lent = true;
    }
    if (now == null || !(d.s > now)) continue;
    const { sources, left } = changeOf(tables, d, env);
    for (const u of sources) {
      at(u).was.e = u.e;
      at(u).e = now;
    }
    for (const u of left) {
      at(u).was.s = u.s;
      at(u).s = now;
    }
  }
  const mine = new Map(marked.map((d) => [`${placeKey(d)} ${d.p}`, d]));

  function restore(list) {
    const seen = new Set();
    return list.map((t) => {
      const { was = {}, ...record } = t;
      if (was.s !== undefined && record.s === now) record.s = was.s;
      if (was.e !== undefined && record.e === now) record.e = was.e;
      if (was.lent) delete record.lock;
      // The mark belongs to the table that was set up, not to a later one in its place.
      delete record.done;
      const key = `${placeKey(record)} ${record.p}`;
      const d = mine.get(key);
      if (d && !seen.has(key)) {
        seen.add(key);
        Object.assign(record, { done: true, s: d.s });
      }
      return record;
    });
  }

  return { tables: out, restore };
}

/** A plan, or an answer with tables, as the input would have it. */
export function restored(answer, restore) {
  if (!answer) return answer;
  const { proposal } = answer;
  return {
    ...answer,
    ...(answer.tables && { tables: restore(answer.tables) }),
    ...(proposal && {
      proposal: {
        ...restored(proposal, restore),
        changes: proposal.changes.map((c) => ({ ...c, from: restore(c.from), to: restore(c.to) })),
      },
    }),
  };
}

/** A generator of plans, run on the prepared records and given back with those of the input. */
export function* throughDone(input, run) {
  const ready = asDone(input, input.tables);
  if (!ready) return yield* run(input);
  const steps = run({ ...input, tables: ready.tables });
  for (;;) {
    const { value, done } = steps.next();
    if (done) return restored(value, ready.restore);
    yield restored(value, ready.restore);
  }
}
