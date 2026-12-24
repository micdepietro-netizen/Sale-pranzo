// Stato iniziale dell'app.
import { clone } from '../core/clone.js';
import { durationFor } from '../reservations/model.js';

/** Le 17 prenotazioni di prova (127 persone), tutte alle 20:30. */
export const SAMPLE_PARTIES = [4, 10, 9, 8, 6, 5, 3, 4, 10, 3, 10, 10, 10, 16, 7, 6, 6];

/** Versione del formato salvato. */
export const VERSION = 7;

/** Impostazioni di spazio, in centimetri. */
export const DEFAULT_SPACING = {
  chair: 45,
  seat: 45,
  side: 35,
  wallc: 30,
  fwallc: 0,
  dims: true,
  main: 90,
  wall: true,
  doors: false,
  comfort: 'compatto',
  rows: true,
  merge: false,
  party: false,
  frow: 45,
  fside: 30,
};

export const DEFAULT_SIM = {
  open: '19:30',
  last: '22:30',
  close: '23:30',
  reset: 20,
  wait: 20,
  order: 'QRS',
  maxMoves: 4,
};
export const DEFAULT_GEN = { n: 30, mode: 'turni', m: [35, 40, 18, 7], seed: 7 };
/** Zona libera della Saletta. */
export const DEFAULT_ZONES = [[75, 75, 210, 440]];

/** Stato nuovo, mai condiviso tra chiamate. */
export function initialState() {
  return {
    ver: VERSION,
    name: '31/12',
    zones: clone(DEFAULT_ZONES),
    scen: {},
    scenDel: {},
    p: { ...DEFAULT_SPACING },
    // reset20: the 10 minute default has nothing to be converted here.
    sim: { ...DEFAULT_SIM, reset20: true },
    gen: clone(DEFAULT_GEN),
    tables: [],
    res: SAMPLE_PARTIES.map((p, i) => ({
      id: i + 1,
      n: 'Gruppo ' + (i + 1),
      t: '20:30',
      p,
      d: durationFor(p),
      r: '',
      sh: 'A',
    })),
    nid: SAMPLE_PARTIES.length + 1,
  };
}
