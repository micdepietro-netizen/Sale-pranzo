// "Disponi i tavoli" and "Rifai da zero" with the engine: the first plan goes on
// the plan at once and better ones take its place, all as one step of "Annulla".
import { effect, signal } from '@preact/signals';
import { toMinutes } from '../../core/format.js';
import { checkEvening } from '../../evening/check.js';
import { tableNames } from '../../evening/names.js';
import { presence } from '../../evening/now.js';
import { canonical } from '../../sync/doc.js';
import { placeKey } from '../../tables/shape.js';
import { ask } from '../controls/Confirm.jsx';
import { amend, ctx, env, remember, rememberSaid, resById, rev, undos } from '../context.js';
import { presentMinute } from '../moment.js';
import { question, stockGiven, thePlanner } from '../planning.js';
import { press } from '../plan/pointer.js';
import { busy, mode, notice, panel, section, timeOpen } from '../view.js';
import { recordsOf } from './records.js';
import { select } from './tables.js';

const FAILED = 'Non sono riuscito a disporre i tavoli. Riprova.';
const CHANGED = 'La serata è cambiata mentre disponevo i tavoli. Riprova.';
/** Milliseconds a plan stays on the page before a better one takes its place. */
const PACE = 500;
/** Times a question is asked again because the evening changed meanwhile. */
const AGAIN = 2;

/**
 * The card of the proposals, or null: {list: plans, shown: index, searching,
 * update: whether the tables people have were kept, proposal: of who changes
 * table, asking to be confirmed}.
 */
export const proposals = signal(null);
/** Set while the number of tables is being asked for: {answer(given)}. */
export const needed = signal(null);

/** The search on screen. */
let run = null;

/** What a plan is computed from, and replaces. */
function evening() {
  const { tables, res, zones, p, sim } = ctx.S;
  const byId = [...tables].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return canonical([byId, res, zones, p, sim]);
}

/** Whether the evening is in progress past its opening. */
export function underWay() {
  const now = presentMinute();
  return now !== null && now >= (toMinutes(ctx.S.sim.open) || 0);
}

/** Resolves to true once the number of tables is there; it opens the options to ask. */
function stock() {
  needed.peek()?.answer(false);
  if (stockGiven()) return Promise.resolve(true);
  return new Promise((done) => {
    const answer = (given) => {
      needed.value = null;
      done(given);
    };
    needed.value = { answer };
    select(-1);
    mode.value = null;
    const open = panel.peek()?.kind === 'arrange' ? panel.peek() : {};
    panel.value = { ...open, kind: 'arrange', focus: {} };
  });
}

// Closed without a number: the question is dropped.
panel.subscribe((open) => {
  if (open?.kind !== 'arrange') needed.peek()?.answer(false);
});

/** The groups with a table who must still have one after a plan. */
const seatedNow = () => new Set(ctx.S.tables.map((t) => t.p).filter((p) => p != null && resById(p)));

/** Those of `had` left without a table, the gone apart. */
function without(tables, had) {
  const seated = new Set(tables.map((t) => t.p));
  const now = presentMinute();
  return [...had]
    .filter((id) => !seated.has(id))
    .map(resById)
    .filter((r) => r && !(now !== null && presence(r, ctx.S.sim, now) === 'gone'));
}

const keepsEveryone = (tables, had = seatedNow()) => !without(tables, had).length;

/** Why a plan cannot go on the page, in a sentence; '' when that is not the reason. */
function refusal(tables, had) {
  const lost = without(tables, had);
  if (!lost.length) return '';
  const who = lost.map((r) => r.n).join(', ');
  return `${who} ${lost.length > 1 ? 'resterebbero' : 'resterebbe'} senza tavolo: non applico la proposta.`;
}

const contents = (tables) => canonical(tables.map(({ id: _, ...t }) => canonical(t)).sort());

/** The groups given more tables than they asked for. */
function divided(tables) {
  return ctx.S.res.flatMap((r) => {
    const n = new Set(tables.filter((t) => t.p === r.id).map(placeKey)).size;
    return n > 1 && n > (+r.tv || 1) ? [[r.id, n]] : [];
  });
}

/** Puts a plan on the page. `step` tells whether the step of "Annulla" is there already. */
function apply(plan, step) {
  const tables = recordsOf(plan.tables);
  if (contents(tables) !== contents(ctx.S.tables)) {
    if (step.pushed) amend();
    else {
      remember();
      rememberSaid();
    }
    step.pushed = true;
    // A table touched meanwhile stays touched, if the plan has it too.
    const held = ctx.S.tables[ctx.sel];
    ctx.sel = held ? tables.findIndex((t) => placeKey(t) === placeKey(held) && t.p === held.p) : -1;
    ctx.S.tables = tables;
  }
  ctx.unplaced = plan.missing.map((m) => m.id);
  ctx.autoSplit = divided(tables);
  ctx.refresh();
}

/**
 * The groups who have sat down since minute `was` and would change table with
 * these: the plan was made for when they could still be moved.
 */
export function seatedSince(tables, was) {
  const now = presentMinute();
  if (now === null || now === was) return [];
  const places = (list, id) =>
    String(
      list
        .filter((t) => t.p === id)
        .map(placeKey)
        .sort(),
    );
  const here = (r, minute) => minute != null && presence(r, ctx.S.sim, minute) === 'here';
  return ctx.S.res.filter((r) => {
    const from = places(ctx.S.tables, r.id);
    return from && here(r, now) && !here(r, was) && places(tables, r.id) !== from;
  });
}

export const satDown = (groups) =>
  `Nel frattempo si ${groups.length > 1 ? 'sono seduti' : 'è seduto'} ${groups.map((r) => r.n).join(', ')}: ricalcolo.`;

/** Asks the engine again, as the plans on screen would move who has sat down. */
function recompute(groups) {
  const old = run;
  old.replaced = true;
  const why = satDown(groups);
  // The same step of "Annulla" goes on.
  start(() => {}, { pushed: old.pushed, why });
  notice.value = why;
}

/** Applies a plan of the search on screen; false when it may not be. */
function show(at, plan) {
  // Under a finger the plan waits for the next one.
  if (at !== run || press.peek() === 'drag' || evening() !== at.key || !keepsEveryone(plan.tables, at.had))
    return false;
  if (seatedSince(plan.tables, at.input.now).length) return false;
  at.applying = true;
  try {
    apply(plan, at);
  } finally {
    at.shown = contents(ctx.S.tables);
    at.key = evening();
    at.applying = false;
  }
  return true;
}

const card = (more) => {
  proposals.value = { ...proposals.peek(), ...more };
};

/** Stops the search, leaving on the page what is shown. */
export function stop() {
  if (proposals.peek()?.searching) {
    thePlanner().cancel();
    card({ searching: false, stopped: true });
  }
}

/** "Tieni questa": the card goes, the plan stays. */
export function keep() {
  stop();
  run = null;
  proposals.value = null;
}

section.subscribe((now) => {
  if (now !== 'plan' && proposals.peek()) keep();
});

export function showProposal(i) {
  const { list } = proposals.peek();
  const sat = seatedSince(list[i].tables, run.input.now);
  if (sat.length) recompute(sat);
  else if (show(run, list[i])) card({ shown: i });
  else notice.value = refusal(list[i].tables, run.had);
}

/** The changes of tables of an update, confirmed. */
export function confirmMoves() {
  const { proposal } = proposals.peek();
  const sat = seatedSince(proposal.tables, run.input.now);
  if (sat.length) return recompute(sat);
  if (!show(run, proposal)) notice.value = refusal(proposal.tables, run.had);
  keep();
}

// A list left open is withdrawn as soon as one of its groups sits down.
effect(() => {
  const proposal = proposals.value?.proposal;
  if (!proposal || !run) return;
  // Reading the present minute draws this again when it moves.
  presentMinute();
  const sat = seatedSince(proposal.tables, run.input.now);
  if (sat.length) queueMicrotask(() => proposals.peek()?.proposal === proposal && recompute(sat));
});

/** The first one is on the page; with `best` another plan takes its place. */
function choose(at, first, others) {
  const best = others.find((p) => p.best);
  // A plan that cannot go on the page never enters the list.
  const rest = others.filter((p) => p !== best && keepsEveryone(p.tables, at.had));
  if (best && show(at, best)) card({ list: [best, first, ...rest] });
  else card({ list: [first, ...rest] });
}

async function search(at, done) {
  const { input, kind } = at;
  const planner = thePlanner();
  // Only the first time: later the page may be busy with something else.
  let told = false;
  const first = (ok) => {
    if (told) return;
    told = true;
    busy.value = null;
    done(ok);
  };
  // When the last plan went on the page, and the one waiting to.
  let shownAt = -Infinity;
  let next = null;
  let timer = 0;
  const wait = () => shownAt + PACE - performance.now();
  const onPlan = (plan) => {
    // Stopped by hand, what is shown stays.
    if (proposals.peek()?.stopped || !show(at, plan)) return;
    shownAt = performance.now();
    proposals.value = { list: [plan], shown: 0, searching: true, update: kind === 'updateEvening' };
    first(true);
  };
  const paced = (plan) => {
    next = plan;
    if (timer) return;
    const show = () => {
      timer = 0;
      onPlan(next);
    };
    if (wait() > 0) timer = setTimeout(show, wait());
    else show();
  };
  try {
    const last = await planner.plan(input, { kind, onPlan: paced });
    // The last one takes the place of any still waiting, at its time.
    clearTimeout(timer);
    if (proposals.peek() && wait() > 0) await new Promise((done) => setTimeout(done, wait()));
    // "Ferma" may have come during that wait.
    if (at.replaced || proposals.peek()?.stopped) return;
    onPlan(last);
    if (at !== run) return first(false);
    if (!proposals.peek()) {
      // No plan could go on the page.
      if (evening() !== at.key) return askAgain(at);
      notice.value = refusal(last.tables, at.had) || FAILED;
      run = null;
      return first(false);
    }
    if (kind === 'updateEvening') {
      const nothing = !at.pushed && !last.proposal && !last.missing.length;
      if (nothing) {
        // After asking again, why it was asked stays said.
        notice.value = at.why || 'Tutti hanno già un tavolo.';
        run = null;
        proposals.value = null;
      } else {
        // Those who got a table at once, without being asked about.
        const given = [...seatedNow()].filter((id) => !at.had.has(id));
        card({ list: [last], searching: false, proposal: last.proposal ?? undefined, given });
      }
      return;
    }
    at.others = true;
    // A list comes back as an object with its places as keys.
    const answer = await planner.plan({ ...input, plan: last }, { kind: 'alternatives' });
    if (at !== run) return;
    choose(
      at,
      last,
      Object.values(answer).filter((p) => p?.tables),
    );
    card({ searching: false });
  } catch (error) {
    if (at.replaced) return;
    if (error.name !== 'AbortError') {
      console.error(error);
      // With a plan on the page, only the search for others has failed.
      notice.value = at.others ? 'Non ho trovato altre proposte.' : FAILED;
    }
    if (at === run) {
      if (proposals.peek()) card({ searching: false });
      // With nothing on screen, a later change asks nothing.
      else run = null;
    }
    first(false);
  }
}

/** Asks the engine for plans of the evening on screen. */
/** `before`: the tables to plan from, when not those on screen. */
function start(done, { again = 0, pushed = false, why = '', before = ctx.S.tables, had } = {}) {
  thePlanner().cancel();
  select(-1);
  mode.value = null;
  timeOpen.value = false;
  if (panel.peek()) panel.value = null;
  notice.value = '';
  proposals.value = null;
  busy.value = { progress: null };
  had ??= seatedNow();
  const kind = underWay() || had.size ? 'updateEvening' : 'planEvening';
  // Who had a table when the button was pressed: the others may get one and lose it
  // again from one proposal to another.
  run = {
    had,
    kind,
    input: question({ tables: before }),
    // Kept as they are, whatever is done to the plan.
    before: structuredClone(before),
    S: ctx.S,
    name: ctx.S.name,
    undos,
    key: evening(),
    again,
    done,
    pushed,
    why,
  };
  search(run, done);
}

/**
 * A table for each group that has none; whoever has one keeps it. Resolves to
 * true as soon as the first plan is on the page, while the search goes on.
 */
export async function autoArrange() {
  if (busy.peek()) return false;
  if (!ctx.S.res.length) {
    notice.value = 'Non ci sono prenotazioni da disporre.';
    return false;
  }
  if (!(await stock())) return false;
  if (busy.peek()) return false;
  return new Promise((done) => start(done));
}

// What is done by others while searching is not overwritten: the question is
// asked again. After the search, a change of the evening ends the choice.
function askAgain(at) {
  const searching = !proposals.peek() || proposals.peek().searching;
  const over = ctx.S !== at.S || ctx.S.name !== at.name || undos !== at.undos;
  run = null;
  // Asked again, the old search says no more: its answer is the new one's.
  const again = searching && !over && at.again < AGAIN;
  if (again) at.replaced = true;
  // Only our own proposal is on the page: the question starts again from the
  // tables of before, and stays one step of "Annulla".
  // Not once a group we gave a table to has arrived at it: it sits there now.
  const arrived = (r) => r.arr != null && !at.had.has(r.id) && ctx.S.tables.some((t) => t.p === r.id);
  const ours = at.pushed && contents(ctx.S.tables) === at.shown && !ctx.S.res.some(arrived);
  const from = ours ? { before: at.before, had: at.had, pushed: true } : {};
  queueMicrotask(() => {
    if (searching) thePlanner().cancel();
    proposals.value = null;
    if (again) return start(at.done, { again: at.again + 1, ...from });
    if (searching && !over) notice.value = CHANGED;
    busy.value = null;
    at.done(false);
  });
}

effect(() => {
  void rev.value;
  const at = run;
  if (at && !at.applying && press.value !== 'drag' && evening() !== at.key) askAgain(at);
});

/** The layouts already analysed, for as long as the rooms and the rules are the same. */
let analysed = { key: '', layouts: new Map() };

/** What checkEvening says of a plan: the move limit apart, in the words of the card. */
export function said(plan) {
  const { sim, res } = ctx.S;
  const limits = { stock: sim.stock ?? null, maxMoves: sim.maxMoves ?? null };
  const key = JSON.stringify([ctx.S.p, ctx.S.zones]);
  if (analysed.key !== key) analysed = { key, layouts: new Map() };
  const at = { ...sim, now: presentMinute() };
  const { warnings } = checkEvening(plan.tables, res, env(), at, limits, analysed.layouts);
  let over = '';
  const others = warnings.filter((w) => {
    const found = /servono (\d+) spostamenti per (.*), il limite è (\d+)$/.exec(w);
    if (found) over ||= `${found[1]} tavoli per ${found[2]}, il limite è ${found[3]}`;
    return !found;
  });
  return { over, others };
}

/** Where each group sits in a list of records, by the names of the tables. */
function sitting(tables) {
  const names = tableNames(tables, env());
  const out = new Map();
  tables.forEach((t, i) => {
    if (t.p == null) return;
    const own = out.get(t.p) ?? { places: new Set(), names: new Set() };
    own.places.add(placeKey(t));
    own.names.add(names[i]);
    out.set(t.p, own);
  });
  return out;
}

/** What the confirmation of "Rifai da zero" tells. */
function telling(plan) {
  const was = sitting(ctx.S.tables);
  const will = sitting(recordsOf(plan.tables));
  const at = (own) => [...own.names].join(' e ');
  const place = (own) => String([...own.places].sort());
  const changed = [];
  const entering = [];
  for (const [id, own] of will) {
    const before = was.get(id);
    if (!before) entering.push(`${resById(id)?.n}: ${at(own)}`);
    else if (place(before) !== place(own)) {
      // A table may keep its name and be made or placed differently.
      const how =
        at(before) === at(own) ? `resta a ${at(own)}, disposto diversamente` : `da ${at(before)} a ${at(own)}`;
      changed.push(`${resById(id)?.n}: ${how}`);
    }
  }
  const n = changed.length;
  const { over, others } = said(plan);
  return [
    n ? (n === 1 ? 'Cambia tavolo 1 gruppo:' : `Cambiano tavolo ${n} gruppi:`) : 'Nessuno cambia tavolo.',
    ...changed,
    ...(entering.length ? ['Trovano posto:', ...entering] : []),
    ...[over, ...others].filter(Boolean).slice(0, 3),
    'Chi è già seduto non si muove.',
  ].join('\n');
}

/** "Rifai da zero": the whole plan again, applied only once confirmed. */
export async function redoFromZero() {
  if (busy.peek() || !(await stock()) || busy.peek()) return false;
  keep();
  select(-1);
  notice.value = '';
  let sat = [];
  // Given up by "Ferma" or by going to another section: nothing changes.
  let stopped = false;
  let leave = () => {};
  const giveUp = () => {
    stopped = true;
    leave();
    busy.value = null;
    thePlanner().cancel();
  };
  const waiting = { progress: null, text: 'Rifaccio la disposizione…', giveUp, action: 'Ferma' };
  try {
    for (let attempt = 0; attempt <= AGAIN; attempt++) {
      const from = evening();
      const input = question();
      busy.value = waiting;
      let first = true;
      leave = section.subscribe(() => {
        // Called once at once, with the section of now.
        if (!first) giveUp();
        first = false;
      });
      const plan = await thePlanner().plan(input, { kind: 'redoEvening' });
      if (stopped) return false;
      leave();
      busy.value = null;
      if (evening() !== from) continue;
      if (contents(recordsOf(plan.tables)) === contents(ctx.S.tables) || !keepsEveryone(plan.tables)) {
        notice.value = sat.length ? satDown(sat) : 'Non ho trovato una disposizione migliore: resta tutto com’è.';
        return false;
      }
      const yes = await ask({ title: 'Rifare da zero?', text: telling(plan), action: 'Rifai', main: true });
      if (!yes) return false;
      if (evening() !== from) continue;
      sat = seatedSince(plan.tables, input.now);
      if (sat.length) {
        notice.value = satDown(sat);
        continue;
      }
      apply(plan, {});
      return true;
    }
    notice.value = CHANGED;
  } catch (error) {
    if (stopped) return false;
    leave();
    busy.value = null;
    if (error.name !== 'AbortError') {
      console.error(error);
      notice.value = FAILED;
    }
  }
  return false;
}
