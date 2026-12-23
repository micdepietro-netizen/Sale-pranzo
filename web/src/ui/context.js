// Stato condiviso dell'interfaccia: lo stato salvato (S) e quello solo
// della pagina (selezione, modalità, risultati dei calcoli).
import { signal } from '@preact/signals';
import { analyze } from '../checks/analyze.js';
import { buildFloor } from '../plan/floor.js';
import { simulate } from '../sim/evening.js';
import { History } from '../state/history.js';
import { roomOfTable } from '../tables/place.js';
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

/** Ricorda i tavoli attuali per «Annulla». rules: settings that the step brings back too. */
export function remember(tables = ctx.S.tables, rules) {
  ctx.history.push(rules ? { tables, rules } : tables);
  canUndo.value = true;
}

/** Remembers the free zones for «Annulla», before one is added or deleted. */
export function rememberZones() {
  ctx.history.push({ zones: ctx.S.zones });
  canUndo.value = true;
}

/** Drops the last step without going back to it. */
export function forget() {
  ctx.history.pop();
  canUndo.value = !ctx.history.empty;
}

export function undo() {
  const step = ctx.history.pop();
  if (!step) return;
  const { tables, rules, zones } = Array.isArray(step) ? { tables: step } : step;
  if (tables) ctx.S.tables = tables;
  if (zones) ctx.S.zones = zones;
  Object.assign(ctx.S.p, rules);
  ctx.sel = -1;
  canUndo.value = !ctx.history.empty;
  refresh();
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
  }
  save();
  rev.value = rev.peek() + 1;
}
