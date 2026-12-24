// Stato condiviso dell'interfaccia: lo stato salvato (S) e quello solo
// della pagina (selezione, modalità, risultati dei calcoli).
import { signal } from '@preact/signals';
import { analyze } from '../checks/analyze.js';
import { buildFloor } from '../plan/floor.js';
import { simulate } from '../sim/evening.js';
import { History } from '../state/history.js';
import { roomOfTable } from '../tables/place.js';
import { blocked, revert, tableChanges } from './live/undo.js';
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
  /** Ora mostrata nella simulazione, in minuti. */
  tNow: 0,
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
 * One entry for each step of ctx.history: what it changed in a shared evening,
 * or null for a step made on this device alone.
 */
const steps = [];
/** The last step is waiting for its change to be sent. */
let waiting = false;
let stepsOf = null;

function push(step) {
  ctx.history.push(step);
  steps.push(null);
  if (steps.length > ctx.history.limit) steps.shift();
  waiting = true;
  canUndo.value = true;
}

/** Ricorda i tavoli attuali per «Annulla». rules: settings that the step brings back too. */
export function remember(tables = ctx.S.tables, rules) {
  push(rules ? { tables, rules } : tables);
}

/** Remembers the free zones for «Annulla», before one is added or deleted. */
export function rememberZones() {
  push({ zones: ctx.S.zones });
}

/**
 * A step that brings a list back. Returns what to call once the other list is on
 * screen, so that later changes to it can be told.
 */
function listStep(step) {
  push(step);
  return () => ctx.history.keep(JSON.stringify(ctx.S.res));
}

/**
 * Remembers the list and the tables for «Annulla», before another list takes
 * their place.
 */
export function rememberList() {
  const { tables, res } = ctx.S;
  return listStep({ tables, res, notes: [ctx.unplaced, ctx.autoSplit] });
}

/**
 * Remembers the whole evening on screen for «Annulla», before another is opened.
 * Whether it has unsaved changes follows from what comes back.
 */
export function rememberEvening() {
  const { tables, res, zones, p, name, opened } = ctx.S;
  const notes = [ctx.unplaced, ctx.autoSplit];
  return listStep({ tables, res, zones, rules: p, name, opened: opened ?? null, notes });
}

/**
 * What "Annulla" would now drop changes of the reservations to bring back: an
 * evening, with its name, or a list; null when nothing would be lost.
 */
export function undoDrops() {
  const top = ctx.history.peek();
  if (top?.list === undefined || top.list === JSON.stringify(ctx.S.res)) return null;
  const { name } = top.step;
  return name === undefined ? {} : { name };
}

/** Empties «Annulla». */
export function forgetHistory() {
  ctx.history.clear();
  steps.length = 0;
  canUndo.value = false;
}

/** Drops the last step without going back to it. */
export function forget() {
  ctx.history.pop();
  steps.pop();
  canUndo.value = !ctx.history.empty;
}

/** The change sent after remember() is the one of that step. */
export function noteStep(view, ops) {
  if (!waiting) return;
  steps[steps.length - 1] = tableChanges(view, ops).map((c) => ({ ...c, label: labelOf(c.id) }));
  waiting = false;
}

/**
 * The evening name is now shared: what cannot be taken back without undoing the
 * work of others is forgotten.
 */
export function forgetSteps(name) {
  if (name !== stepsOf || steps.includes(null)) forgetHistory();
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
  const { tables, res, rules, zones, name, opened, notes } = Array.isArray(step) ? { tables: step } : step;
  if (tables) ctx.S.tables = tables;
  if (res) ctx.S.res = res;
  if (zones) ctx.S.zones = zones;
  if (notes) [ctx.unplaced, ctx.autoSplit] = notes;
  if (name !== undefined) {
    ctx.S.name = name;
    if (opened === null) delete ctx.S.opened;
    else ctx.S.opened = opened;
  }
  if (rules) {
    Object.assign(ctx.S.p, rules);
    rebuildFloor();
  }
}

/** Takes back what a step changed in a shared evening; false when nothing is left of it. */
function takeBack(changes) {
  // Said only of what another device changed: the rest was changed here.
  const no = blocked(ctx.S.tables, changes).filter((b) => ctx.editors.has(b.id));
  const next = revert(ctx.S.tables, changes);
  if (no.length) sayBlocked(no);
  else if (JSON.stringify(next) === JSON.stringify(ctx.S.tables)) return false;
  ctx.S.tables = next;
  return true;
}

/**
 * Takes back the last step. In a shared evening, what others changed since is
 * left alone and said; a step with nothing left to take back is passed over.
 */
export function undo() {
  if (ctx.history.empty) return;
  while (!ctx.history.empty) {
    const step = ctx.history.pop();
    const changes = steps.pop();
    waiting = false;
    if (!changes) {
      goBack(step);
      break;
    }
    if (takeBack(changes)) break;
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

export function refresh(light = false) {
  // A group is without room only while it exists and has no table.
  ctx.unplaced = ctx.unplaced.filter((id) => resById(id) && !ctx.S.tables.some((t) => t.p === id));
  ctx.A = analyze(ctx.S.tables, env(), light);
  if (!light) {
    runSimulation();
    ctx.changed();
  }
  save();
  rev.value = rev.peek() + 1;
}
