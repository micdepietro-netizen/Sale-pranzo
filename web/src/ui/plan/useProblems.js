// What the capsule and "Controlli" say. An evening with nothing about the time
// is judged as one moment; any other as a whole, by checkEvening, off the path of
// a drag and a moment at a time.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { analyze } from '../../checks/analyze.js';
import { hhmm } from '../../core/format.js';
import { checkEvening, layoutsAhead, renamed } from '../../evening/check.js';
import { tableStates } from '../../evening/states.js';
import { ctx, env } from '../context.js';
import { eveningNow, isTimed, presentMinute } from '../moment.js';
import { fitted, groupName, problems, tableProblems, withGrid } from './labels.js';
import { press } from './pointer.js';

/** The layouts already analysed, for as long as the rooms and the rules are the same. */
let kept = { key: '', layouts: new Map() };
function layoutsFor({ S }) {
  const key = JSON.stringify([S.p, S.zones]);
  if (kept.key !== key || kept.layouts.size > 500) kept = { key, layouts: new Map() };
  return kept.layouts;
}

const whole = (S) => isTimed(S) || S.sim.stock != null || S.sim.maxMoves != null;

/**
 * checkEvening of the evening on screen, for the version it was made from. The
 * last one stays until the next is ready.
 */
function useEveningCheck(now) {
  const { S, A, version } = ctx;
  const due = whole(S) && press.value !== 'drag';
  const [made, setMade] = useState(null);
  useEffect(() => {
    if (!due) return;
    const around = env();
    const layouts = layoutsFor(ctx);
    const names = A.g.map((g) => g.id);
    const steps = layoutsAhead(S.tables, around, layouts);
    let timer;
    const run = () => {
      if (!steps.next().done) {
        timer = setTimeout(run);
        return;
      }
      const limits = { stock: S.sim.stock ?? null, maxMoves: S.sim.maxMoves ?? null };
      // At the present minute, or a table given to a group already late reads as not ready.
      // Who waits behind a group past its time is named only once due or there.
      const shown = { names, dueOnly: true };
      const found = checkEvening(S.tables, S.res, around, { ...S.sim, now }, limits, layouts, shown);
      // By record, as a later change may move them in the list.
      const byRecord = new Map(S.tables.map((t, i) => [t, found.byTable[i]]));
      const waits = (found.waits ?? []).map(({ text, i }) => [text, S.tables[i]]);
      setMade({ version, general: found.general, byRecord, waits });
    };
    timer = setTimeout(run);
    return () => clearTimeout(timer);
  }, [due, version, S, now]);
  return made;
}

/**
 * The analysis problems() reads, of the whole evening. Until the check of the
 * last change is ready, and under a finger, the tables on the floor are judged
 * as they are now and the others as they were.
 */
function eveningAnalysis(made, floor) {
  const { S, A, version } = ctx;
  const stored = S.tables.map((t) => made?.byRecord.get(t) ?? []);
  const waits = new Map(made?.waits.map(([text, t]) => [text, S.tables.indexOf(t)]));
  if (made?.version === version) return { g: A.g, V: stored, msgs: made.general, waits };
  const tables = floor.indexes.map((i) => S.tables[i]);
  const light = analyze(tables, env(), true);
  const names = floor.indexes.map((i) => A.g[i].id);
  const live = { ...light, V: light.V.map((v) => v.map((line) => renamed(line, light.g, names))) };
  const grid = { msgs: made?.general ?? [], V: floor.indexes.map((i) => stored[i]) };
  const { V, msgs } = withGrid(live, grid);
  const all = [...stored];
  floor.indexes.forEach((i, k) => (all[i] = V[k]));
  return { g: A.g, V: all, msgs, waits };
}

/** The groups past their time now, each at its table. */
export function lateNow() {
  const now = presentMinute();
  if (now === null) return [];
  const states = tableStates(ctx.S.tables, ctx.S.res, env(), ctx.S.sim, { at: now, now, evening: eveningNow() });
  return states
    .filter((s) => s.state === 'late')
    .map((s) => ({
      ok: false,
      text: `${s.name}: ${groupName(s.who.name)} doveva liberare alle ${hhmm(s.until)}`,
      short: fitted(`${s.name}: `, 'in ritardo'),
      tables: [s.i],
    }));
}

/** The problems, a group waiting after the late one it waits for, then the rest. */
const rank = (p) => (p.ok ? 2 : p.unmarked ? 1 : 0);

/** One line for each text, however many records or moments say it. */
function once(list) {
  const byText = new Map();
  for (const p of list) {
    const found = byText.get(p.text);
    if (found) found.tables = [...new Set([...found.tables, ...p.tables])];
    else byText.set(p.text, { ...p });
  }
  return [...byText.values()];
}

/**
 * list: all there is to say, problems first; wrong: the problems; marked: what
 * is wrong with each table, by index. checked is the analysis of an evening
 * judged as one moment; floor is of useFloor().
 */
export function useProblems(checked, floor) {
  const { S, version } = ctx;
  const timed = whole(S);
  const now = timed ? presentMinute() : null;
  const made = useEveningCheck(now);
  const dragged = press.value === 'drag';
  const lastLate = useRef([]);
  return useMemo(() => {
    const A = timed ? eveningAnalysis(made, floor) : checked;
    const found = problems({ S, A, unplaced: ctx.unplaced, autoSplit: ctx.autoSplit });
    const plain = timed ? once(found) : found;
    // Under a finger the late groups are those of before.
    if (timed && !dragged) lastLate.current = lateNow();
    const late = timed ? lastLate.current : [];
    const list = [...plain, ...late].sort((a, b) => rank(a) - rank(b));
    const wrong = list.filter((p) => !p.ok);
    return { list, wrong, marked: tableProblems(plain, S.tables.length) };
  }, [checked, made, timed, now, dragged, timed && version, ctx.unplaced, ctx.autoSplit]);
}
