// Stato condiviso dell'interfaccia: lo stato salvato (S) e quello solo
// della pagina (selezione, modalità, risultati dei calcoli).
import { signal } from '@preact/signals';
import { analyze } from '../checks/analyze.js';
import { tableNames } from '../evening/names.js';
import { seatedGeometry } from '../evening/seats.js';
import { buildFloor } from '../plan/floor.js';
import { simulate } from '../sim/evening.js';
import { ENTRY_KEYS, readEntries, writeEntries } from '../state/entries.js';
import { History } from '../state/history.js';
import { canonical, diff } from '../sync/doc.js';
import { fieldGroups } from '../sync/merge.js';
import { geometry } from '../tables/geom.js';
import { roomOfTable } from '../tables/place.js';
import { live } from './live/state.js';
import { blocked, changesOf, takeBackStep } from './live/undo.js';
import { notUndone, tell } from './live/words.js';
import { save } from './storage.js';

export const ctx = {
  /** Stato salvato: tavoli, prenotazioni, impostazioni, serate. */
  S: null,
  /** Pavimento su griglia per le impostazioni correnti. */
  floor: null,
  /** Ultima analisi della pianta. */
  A: null,
  /** Ultima simulazione della serata. */
  SIM: null,
  /** Indice del tavolo selezionato, -1 nessuno. */
  sel: -1,
  /** The card of the marked table is open: see actions/tables.js. */
  card: false,
  /** Ora mostrata nella simulazione, in minuti. */
  tNow: 0,
  /** Grows at every recalculation: what is built from the evening is built again. */
  version: 0,
  /** Prenotazioni rimaste senza posto e gruppi divisi dall'ultima disposizione. */
  unplaced: [],
  autoSplit: [],
  history: new History(),
  /** Recalculates, saves and redraws (light: only what a drag needs). */
  refresh,
  /** Told that the plan changed here. Set by main. */
  changed: () => {},
  /** Who changed last each table of the shared evening, by id, when known. */
  editors: new Map(),
};

/** Grows at every refresh: components read it to redraw from ctx. */
export const rev = signal(0);
export const canUndo = signal(false);

/** Prenotazione con quell'id. */
export const resById = (id) => ctx.S.res.find((r) => r.id === id);

/** Ambiente per i calcoli. */
export const env = () => ({ p: ctx.S.p, floor: ctx.floor, zones: ctx.S.zones, order: ctx.S.sim.order, resById });

/** Ricostruisce il pavimento dopo aver cambiato porte o sala unica. */
export const rebuildFloor = () => (ctx.floor = buildFloor(ctx.S.p));

/** Sala del tavolo con le impostazioni correnti. */
export const roomOf = (t) => roomOfTable(t, ctx.S.p.merge);

/**
 * One entry for each step of ctx.history. changes: what it changed in a shared
 * evening, null for a step made on this device alone. kinds: of which the step
 * carries changes. offline: what recorded the shared evening when it was made.
 */
const steps = [];
/** The step whose fields are noted at the next recalculation: {entry, before}. */
let unsettled = null;
/** The last step is waiting for its change to be sent. */
let waiting = false;
let stepsOf = null;

function push(step, kinds, settings = []) {
  settle();
  ctx.history.push(step);
  steps.push({ changes: null, kinds, settings, offline: live.offline });
  if (steps.length > ctx.history.limit) steps.shift();
  waiting = true;
  canUndo.value = true;
}

/**
 * Keeps on the step just remembered what the last arrangement had said of the
 * groups left out and divided, before another one says something else.
 */
export function rememberSaid() {
  steps.at(-1).said = [ctx.unplaced, ctx.autoSplit];
}

/** Grows at every "Annulla". */
export let undos = 0;

/** What is sent next belongs to the last step too: the same change made better. */
export function amend() {
  if (steps.length) waiting = true;
}

const same = (a, b) => canonical(a) === canonical(b);

/**
 * What a step found, once it writes the same thing again: what someone else
 * changed between the two writings is not of the step, and stays.
 */
function found(first, later) {
  const { before, after } = first;
  if (!before || !after || !later.before || same(after, later.before)) return before;
  if (first.k !== 't' && first.k !== 'r') return later.before;
  const out = { ...before };
  for (const group of fieldGroups(before, after, later.before)) {
    if (group.every((k) => same(after[k], later.before[k]))) continue;
    for (const k of group) {
      if (later.before[k] === undefined) delete out[k];
      else out[k] = later.before[k];
    }
  }
  return out;
}

/** The changes of a step followed by later ones of the same step. */
function joined(first, later) {
  const out = new Map(first.map((c) => [`${c.k} ${c.id}`, c]));
  for (const c of later) {
    const key = `${c.k} ${c.id}`;
    const before = out.has(key) ? found(out.get(key), c) : c.before;
    // Made and unmade within the step: nothing to take back.
    if (before === null && c.after === null) out.delete(key);
    else out.set(key, { ...c, before });
  }
  return [...out.values()];
}

/** Ricorda i tavoli attuali per «Annulla». rules: settings that the step brings back too. */
export function remember(tables = ctx.S.tables, rules) {
  if (rules) push({ tables, rules }, ['t', 'm'], Object.keys(rules));
  else push(tables, ['t']);
}

/** Remembers the free zones for «Annulla», before one is added or deleted. */
export function rememberZones() {
  push({ zones: ctx.S.zones }, ['z']);
}

/**
 * A step that brings a list back. Returns what to call once the other list is on
 * screen, so that later changes to it can be told.
 */
function listStep(step) {
  push(step, ['t', 'r', 'ro']);
  return () => ctx.history.keep(JSON.stringify(ctx.S.res));
}

/**
 * A table that is not shared has no id: it is known by what a step that marks or
 * seats it leaves as it is.
 */
function identified(tables) {
  const seen = new Map();
  return tables.map((t) => {
    if (t.id !== undefined) return t;
    const look = JSON.stringify([t.x, t.y, t.k, t.rot, t.h, t.sh, t.a, t.mir, t.in, t.s, t.manual, t.sides]);
    seen.set(look, (seen.get(look) ?? 0) + 1);
    return { ...t, id: `${look}#${seen.get(look)}`, unnamed: true };
  });
}

function unnamed(t) {
  if (!t.unnamed) return t;
  const rest = { ...t };
  delete rest.id;
  delete rest.unnamed;
  return rest;
}

/** The tables and the list as a document, to tell what changed between two. */
const asDoc = ({ tables, res }) => ({
  t: Object.fromEntries(identified(tables).map((t) => [String(t.id), t])),
  r: Object.fromEntries(res.map((r) => [String(r.id), r])),
  ro: res.map((r) => String(r.id)),
  z: [],
  m: {},
});

/** Notes on the step of rememberList what it changed, now that it is written. */
function settle() {
  if (!unsettled) return;
  const { entry, before } = unsettled;
  unsettled = null;
  const a = asDoc(before);
  // Copied: what is written later must not change what the step is known to have done.
  const made = structuredClone(changesOf(a, diff(a, asDoc(ctx.S))));
  // A step written in more than once keeps what it found the first time.
  entry.fields = entry.fields ? joined(entry.fields, made) : made;
}

/**
 * Remembers the list and the tables for «Annulla», before they are written:
 * what the writing changes, up to the next recalculation, is what goes back.
 * whole: another list takes their place, and it is the old one that comes back.
 */
export function rememberList(whole) {
  const { tables, res } = ctx.S;
  const done = listStep({ tables, res, notes: [ctx.unplaced, ctx.autoSplit] });
  if (!whole) unsettled = { entry: steps.at(-1), before: structuredClone({ tables, res }) };
  return done;
}

/**
 * rememberList for the panel of a booking, before a field or its table is
 * written: all that one visit writes is one step of "Annulla", as long as
 * nothing else was done in between.
 */
export function rememberBooking(visit) {
  const top = steps.at(-1);
  if (top?.visit === visit) {
    settle();
    amend();
    unsettled = { entry: top, before: structuredClone({ tables: ctx.S.tables, res: ctx.S.res }) };
  } else {
    rememberList();
    steps.at(-1).visit = visit;
  }
  // Noted at once: a held button writes again before the next recalculation.
  return () => {
    settle();
    // Back to where it was: there is nothing to take back, and no step.
    if (!steps.at(-1).fields.every((c) => same(c.before, c.after))) return;
    forget();
    waiting = false;
  };
}

/**
 * Remembers the whole evening on screen for «Annulla», before another is opened.
 * Whether it has unsaved changes follows from what comes back. made: a saved
 * evening that the step creates, dropped with it while it is still empty.
 */
export function rememberEvening(made) {
  const { tables, res, zones, p, name, opened } = ctx.S;
  const notes = [ctx.unplaced, ctx.autoSplit];
  // Of the settings, only those that an evening keeps.
  const rules = { doors: p.doors, party: p.party, merge: p.merge };
  const kept = readEntries(ctx.S);
  return listStep({ tables, res, zones, rules, kept, name, opened: opened ?? null, notes, made });
}

/** Remembers the date of the open evening, for "Annulla" before it changes to next. */
export function rememberDate(next) {
  push({ date: [ctx.S.sim.date ?? null, next] }, []);
}

/**
 * What "Annulla" would now drop changes of the reservations to bring back: an
 * evening, with its name, or a list; null when nothing would be lost.
 */
export function undoDrops() {
  // Taken back field by field, a step drops nothing.
  if (steps.at(-1)?.changes || steps.at(-1)?.fields) return null;
  const top = ctx.history.peek();
  if (top?.list === undefined || top.list === JSON.stringify(ctx.S.res)) return null;
  const { name } = top.step;
  return name === undefined ? {} : { name };
}

/** Empties «Annulla». */
export function forgetHistory() {
  ctx.history.clear();
  steps.length = 0;
  unsettled = null;
  waiting = false;
  canUndo.value = false;
}

/** Drops the last step without going back to it. */
export function forget() {
  unsettled = null;
  ctx.history.pop();
  steps.pop();
  canUndo.value = !ctx.history.empty;
}

/** The change sent after remember() is the one of that step. */
export function noteStep(view, ops) {
  if (!waiting) return;
  const step = steps.at(-1);
  const own = ops.filter((o) => step.kinds.includes(o.k));
  const made = changesOf(view, own).map((c) => (c.k === 't' ? { ...c, label: labelOf(c.id) } : c));
  step.changes = step.changes ? joined(step.changes, made) : made;
  waiting = false;
}

/**
 * The evening name is now shared: what cannot be taken back without undoing the
 * work of others is forgotten.
 */
export function forgetSteps(name) {
  if (name !== stepsOf || steps.some((s) => !s.changes)) forgetHistory();
  stepsOf = name;
}

/** The label the table has now, if it is there. */
const labelOf = (id) => ctx.A?.g[ctx.S.tables.findIndex((t) => t.id === id)]?.id;

function sayBlocked(list) {
  const items = list.map(({ id, gone, change }) => ({ name: labelOf(id) ?? change.label ?? 'Un tavolo', gone }));
  tell(notUndone(items, ctx.editors.get(list[0].id)));
}

/** Puts back everything the step kept, for a step made on this device alone. */
function goBack(step) {
  const { tables, res, rules, kept, zones, name, opened, notes, made } = Array.isArray(step) ? { tables: step } : step;
  const empty = made !== undefined && ctx.S.scen[made];
  if (empty && !empty.tables.length && !empty.res.length) delete ctx.S.scen[made];
  if (tables) ctx.S.tables = tables;
  if (res) ctx.S.res = res;
  if (zones) ctx.S.zones = zones;
  if (notes) [ctx.unplaced, ctx.autoSplit] = notes;
  if (name !== undefined) {
    ctx.S.name = name;
    if (opened === null) delete ctx.S.opened;
    else ctx.S.opened = opened;
  }
  if (rules) Object.assign(ctx.S.p, rules);
  // Also what the evening of before did not have, as its date.
  if (kept) writeEntries(ctx.S, kept, ENTRY_KEYS);
  if (rules) rebuildFloor();
}

/**
 * What was said of the groups the step wrote goes back with them; of the others
 * it stays what is said now.
 */
function sayAgain([unplaced, autoSplit], changes) {
  const ids = new Set();
  for (const { k, id, before, after } of changes) {
    if (k === 'r') ids.add(id);
    if (k === 't') for (const t of [before, after]) if (t?.p != null) ids.add(String(t.p));
  }
  const own = (id) => ids.has(String(id));
  ctx.unplaced = [...ctx.unplaced.filter((id) => !own(id)), ...unplaced.filter(own)];
  ctx.autoSplit = [...ctx.autoSplit.filter(([id]) => !own(id)), ...autoSplit.filter(([id]) => own(id))];
}

/** Takes back what a step changed in a shared evening; false when nothing is left of it. */
function takeBack(step, { changes, settings }) {
  const { tables, res, zones, p } = ctx.S;
  const now = { tables, res, zones, m: Object.fromEntries(settings.map((k) => [k, !!p[k]])) };
  // Said only of what another device changed: the rest was changed here.
  const own = changes.filter((c) => c.k === 't');
  const no = blocked(tables, own).filter((b) => ctx.editors.has(b.id));
  const next = takeBackStep(now, changes, settings);
  if (no.length) sayBlocked(no);
  else if (JSON.stringify(next) === JSON.stringify(now)) return false;
  Object.assign(ctx.S, { tables: next.tables, res: next.res, zones: next.zones });
  Object.assign(ctx.S.p, next.m);
  if (settings.length) rebuildFloor();
  if (step.notes) sayAgain(step.notes, changes);
  return true;
}

/** The same without a server: what the step wrote goes back, if it is still there. */
function takeBackFields(step, fields) {
  const { tables, res, zones } = ctx.S;
  const now = { tables: identified(tables), res, zones, m: {} };
  const next = takeBackStep(now, fields, []);
  if (JSON.stringify(next) === JSON.stringify(now)) return false;
  ctx.S.tables = next.tables.map(unnamed);
  ctx.S.res = next.res;
  if (step.notes) sayAgain(step.notes, fields);
  return true;
}

/**
 * Takes back the last step. In a shared evening, what others changed since is
 * left alone and said; a step with nothing left to take back is passed over.
 */
export function undo() {
  if (ctx.history.empty) return;
  settle();
  undos++;
  let passed = false;
  while (!ctx.history.empty) {
    // Past a step with nothing left to take back, never on to one that puts a
    // whole list or all the tables back: that one is pressed, and asked, itself.
    const next = steps.at(-1);
    if (passed && !next.changes && !next.fields && !ctx.history.peek().step.date) break;
    passed = true;
    const step = ctx.history.pop();
    const entry = steps.pop();
    waiting = false;
    if (step.date) {
      // The same for a shared evening: not over a date that someone else set since.
      const [was, set] = step.date;
      if (ctx.S.sim.date !== set) continue;
      writeEntries(ctx.S, { date: was }, ['date']);
      break;
    }
    if (!entry.changes && entry.fields) {
      if (!takeBackFields(step, entry.fields)) continue;
    } else if (!entry.changes) {
      goBack(step);
      // Back on the evening that was being recorded without the server.
      if (entry.offline && entry.offline.name === ctx.S.name) live.offline = entry.offline;
    } else if (!takeBack(step, entry)) continue;
    if (entry.said) [ctx.unplaced, ctx.autoSplit] = entry.said;
    break;
  }
  ctx.sel = -1;
  canUndo.value = !ctx.history.empty;
  ctx.refresh();
}

function runSimulation() {
  ctx.SIM = simulate(ctx.S.tables, ctx.A, ctx.S.res, ctx.S.sim);
  if (ctx.tNow < ctx.SIM.open || ctx.tNow > ctx.SIM.close) ctx.tNow = Math.min(ctx.SIM.close, ctx.SIM.open + 60);
}

/** Another list or evening: what the last arrangement said is not about it. */
export function forgetArrangement() {
  ctx.unplaced = [];
  ctx.autoSplit = [];
}

const usedInTurn = (tables) => tables.some((t) => t.s !== undefined || t.e !== undefined);

/**
 * analyze for the tables on screen. Under a finger, where records share their
 * places in turn, only their geometry: judged together they would all overlap,
 * and Pianta judges the floor at its minute itself.
 */
function analysis(light) {
  const { tables, sim } = ctx.S;
  if (!usedInTurn(tables)) return analyze(tables, env(), light);
  if (light) {
    // Pianta measures its floor itself: the others stay as they were.
    const g = tables.map((t) => ({ ...(judged.get(t) ?? geometry([t], env())[0]) }));
    return { g, V: tables.map(() => []), msgs: [] };
  }
  const found = analyze(tables, env());
  // The chairs of each record are those it has at its own minute.
  const g = seatedGeometry(tables, resById, env(), sim);
  judged = new WeakMap(tables.map((t, i) => [t, g[i]]));
  return { ...found, g };
}

/** The geometry of the last whole recalculation, by record. */
let judged = new WeakMap();

/** The names given at the last whole recalculation, by record. */
let named = new WeakMap();

/**
 * A table used by several groups has one name all evening, not one for each
 * record. Under a finger the names stay as they were: nothing is renamed before
 * the table is let go, and the frame is short of time.
 */
function nameForEvening(geometry, light) {
  const { tables } = ctx.S;
  if (!usedInTurn(tables)) return;
  if (!light || !tables.every((t) => named.has(t))) {
    const names = tableNames(tables, env());
    named = new WeakMap(tables.map((t, i) => [t, names[i]]));
  }
  tables.forEach((t, i) => (geometry[i].id = named.get(t)));
}

export function refresh(light = false) {
  // A group is without room only while it exists and has no table.
  ctx.unplaced = ctx.unplaced.filter((id) => resById(id) && !ctx.S.tables.some((t) => t.p === id));
  if (!light) settle();
  ctx.version++;
  ctx.A = analysis(light);
  nameForEvening(ctx.A.g, light);
  if (!light) {
    runSimulation();
    ctx.changed();
  }
  save();
  rev.value = rev.peek() + 1;
}
