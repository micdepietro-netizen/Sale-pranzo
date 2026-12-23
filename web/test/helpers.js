// Ambiente di prova: impostazioni iniziali e pavimento costruito per quelle.
import { buildFloor } from '../src/plan/floor.js';
import { DEFAULT_SPACING } from '../src/state/defaults.js';

/** Ambiente per i calcoli, con impostazioni modificabili. */
export function makeEnv(overrides = {}, reservations = []) {
  const p = { ...DEFAULT_SPACING, ...overrides };
  return {
    p,
    floor: buildFloor(p),
    zones: overrides.zones ?? [],
    order: 'QRS',
    resById: (id) => reservations.find((r) => r.id === id),
  };
}

/** Tavolo con valori predefiniti. */
export function table(fields) {
  return { x: 0, y: 0, sh: 'I', k: 1, a: 0, rot: 0, mir: 0, h: [1, 1], in: 1, p: null, ...fields };
}
