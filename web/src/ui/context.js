// Stato condiviso dell'interfaccia: lo stato salvato (S) e quello solo
// della pagina (selezione, modalità, risultati dei calcoli).
import { buildFloor } from '../plan/floor.js';
import { History } from '../state/history.js';
import { roomOfTable } from '../tables/place.js';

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
  addMode: false,
  zoneMode: false,
  /** Ora mostrata nella simulazione, in minuti. */
  tNow: 0,
  tab: 'layout',
  /** Prenotazioni rimaste senza posto e gruppi divisi dall'ultima disposizione. */
  unplaced: [],
  autoSplit: [],
  history: new History(),
  /** Immagine delle zone di passaggio. */
  overlayURL: '',
  /** Ridisegna tutto (light: solo pianta e avvisi dei tavoli). Impostata da main. */
  refresh: () => {},
};

/** Prenotazione con quell'id. */
export const resById = (id) => ctx.S.res.find((r) => r.id === id);

/** Ambiente per i calcoli. */
export const env = () => ({ p: ctx.S.p, floor: ctx.floor, zones: ctx.S.zones, order: ctx.S.sim.order, resById });

/** Ricostruisce il pavimento dopo aver cambiato porte o sala unica. */
export const rebuildFloor = () => (ctx.floor = buildFloor(ctx.S.p));

/** Sala del tavolo con le impostazioni correnti. */
export const roomOf = (t) => roomOfTable(t, ctx.S.p.merge);

/** Ricorda i tavoli attuali per «Annulla». */
export function remember(tables = ctx.S.tables) {
  ctx.history.push(tables);
  document.getElementById('undo').disabled = false;
}
