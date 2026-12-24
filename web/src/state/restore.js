// Ripristino di uno stato salvato, anche nei formati delle versioni precedenti.
import { clone } from '../core/clone.js';
import { readTime } from '../reservations/model.js';
import { cleanReservation, cleanTable, repairEntries } from './entries.js';
import { withEntries } from './evenings.js';
import { DEFAULT_GEN, DEFAULT_SIM, DEFAULT_SPACING, DEFAULT_ZONES, VERSION, initialState } from './defaults.js';

/** Completa un tavolo salvato con i campi aggiunti nel tempo. */
export function normalizeTable(t) {
  t.k = t.k || 1;
  t.h = t.h || [1, 1];
  if (t.rot === undefined) {
    t.rot = t.v ? 1 : 0;
    delete t.v;
  }
  t.sh = t.sh || 'I';
  t.a = t.a || 0;
  t.mir = t.mir || 0;
  if (t.in === undefined) t.in = 1;
  return cleanTable(t);
}

/**
 * Writes the time of a reservation as HH:MM. Older versions kept it as pasted;
 * one that cannot be understood stays as it is.
 */
export function normalizeReservation(r) {
  r.t = readTime(r.t) ?? r.t;
  return cleanReservation(r);
}

/** Aggiorna uno stato salvato da una versione precedente. Modifica s. */
export function migrate(s) {
  const ver = s.ver || 0;
  if (ver < 3) {
    const toAuto = (list) => (list || []).forEach((r) => (!r.sh || r.sh === 'I') && (r.sh = 'A'));
    toAuto(s.res);
    Object.values(s.scen || {}).forEach((d) => toAuto(d.res));
  }
  if (ver < 4) {
    if (s.p.seat === 60) s.p.seat = 45;
    if (!s.p.side) s.p.side = 35;
    if (s.p.wallc == null) s.p.wallc = 0;
    if (s.p.dims == null) s.p.dims = true;
    (s.zones || []).forEach((z) => z[0] === 75 && z[1] === 75 && z[3] === 435 && (z[3] = 440));
  }
  if (ver < 5) {
    if (!s.p.wallc) s.p.wallc = 30;
    if (s.p.fwallc == null) s.p.fwallc = 0;
  }
  if (ver < 6) (s.zones || []).forEach((z) => z[0] === 75 && z[1] === 75 && z[2] === 245 && (z[2] = 210));
  // The time between two groups went from 10 to 20 minutes. Once: a 10 chosen
  // afterwards stays. 3.0.1 writes the state back as version 6, so the note that
  // it was done is in sim, which it keeps as it is.
  s.sim ||= {};
  if (ver < 7 && !s.sim.reset20 && +s.sim.reset === 10) s.sim.reset = DEFAULT_SIM.reset;
  s.sim.reset20 = true;
  if (ver < 7) {
    // What was noted to tell an untouched plan now holds the entries too.
    for (const key of ['fresh', 'unarranged']) if (s[key]) s[key] = withEntries(s[key], s);
  }
  s.ver = VERSION;
  return s;
}

const SECTIONS = ['plan', 'bookings', 'evening', 'more'];
const OLD_SECTIONS = { layout: 'plan', sim: 'evening' };

/** Section of the app for a saved tab name, old or new. */
export function sectionOf(tab) {
  const name = OLD_SECTIONS[tab] ?? tab;
  return SECTIONS.includes(name) ? name : 'plan';
}

/** Section of the app for a saved state. */
export const savedSection = (saved) => sectionOf(saved?.section ?? saved?.tab);

/** Stato da usare all'avvio: quello salvato se valido, altrimenti quello iniziale. */
export function restore(saved) {
  const base = initialState();
  let s = base;
  if (saved && Array.isArray(saved.tables) && Array.isArray(saved.res)) {
    s = {
      ...base,
      ...saved,
      p: { ...DEFAULT_SPACING, ...saved.p },
      sim: { ...DEFAULT_SIM, ...saved.sim },
      gen: { ...DEFAULT_GEN, ...saved.gen },
    };
    s.tables.forEach(normalizeTable);
    s.res.forEach(normalizeReservation);
  }
  migrate(s);
  repairEntries(s, initialState());
  if (!Array.isArray(s.zones)) s.zones = clone(DEFAULT_ZONES);
  s.scen = s.scen || {};
  s.scenDel = s.scenDel || {};
  s.name = s.name || base.name;
  return s;
}

/** Parte dello stato da salvare. */
export function snapshot(s, tab) {
  const section = sectionOf(tab);
  return {
    ver: s.ver,
    name: s.name,
    // The evening saved or opened in this app, and the plan of the first start.
    ...(s.opened && { opened: s.opened }),
    ...(s.fresh && { fresh: s.fresh }),
    // Set while the first arrangement has not ended.
    ...(s.unarranged && { unarranged: s.unarranged }),
    p: s.p,
    sim: s.sim,
    gen: s.gen,
    tables: s.tables,
    res: s.res,
    nid: s.nid,
    zones: s.zones,
    scen: s.scen,
    scenDel: s.scenDel,
    section,
    // For v3.0.1, should the server go back to it: under any name but its two,
    // it shows no section.
    tab: section === 'evening' ? 'sim' : 'layout',
  };
}
