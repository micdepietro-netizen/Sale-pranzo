// The evenings and the questions that are measured, the same for every run.
import { readFileSync } from 'node:fs';
import { parseReservations } from '../../src/reservations/model.js';
import { seeded } from '../../src/reservations/generate.js';
import { hhmm, toMinutes } from '../../src/core/format.js';
import { DEFAULT_ZONES, initialState } from '../../src/state/defaults.js';
import { fullEvening, reuseEvening } from '../../test/evenings.js';
import { makeEnv } from '../../test/helpers.js';

export const SIM = { open: '19:30', reset: 20 };
export const LIMITS = { stock: null, maxMoves: 4 };

/** A list of reservations as written in the golden scenarios, which do not export it. */
function pasted(name) {
  const source = readFileSync(new URL('../golden/scenarios.cjs', import.meta.url), 'utf8');
  const found = source.match(new RegExp(`const ${name} =\\s*'([^']*)'`));
  if (!found) throw new Error(`list ${name} not found in scenarios.cjs`);
  let id = 0;
  return parseReservations(found[1].replaceAll('\\n', '\n'), () => ++id).list;
}

// Settings as the scenarios set them; atLeast is the people to seat.
const RECORDED = {
  default: { reservations: () => initialState().res, p: {}, atLeast: 127 },
  mix: { reservations: () => pasted('MIX'), p: {}, atLeast: 124 },
  '92 separate': { reservations: () => pasted('TONIGHT'), p: { merge: false, doors: false }, atLeast: 40 },
  '92 merged': { reservations: () => pasted('TONIGHT'), p: { merge: true, doors: true }, atLeast: 132 },
  '150 normal': { reservations: () => pasted('USER5'), p: { party: false }, atLeast: 122 },
  '150 party': { reservations: () => pasted('USER5'), p: { party: true }, atLeast: 122 },
};

// Most people left out of a full evening.
const MOST_LEFT = { 1: 6, 3: 8, 5: 8 };

const range = (n) => Array.from({ length: n }, (_, i) => i + 1);
const full = (seed) => ({ name: `full ${seed}`, kind: 'full', seed, mostLeft: MOST_LEFT[seed] });
const reuse = (seed) => ({ name: `reuse ${seed}`, kind: 'reuse', seed });
const recorded = (name) => ({ name, kind: 'recorded', atLeast: RECORDED[name].atLeast });

export function tableEvenings(quick) {
  if (quick) return [recorded('default'), full(1), reuse(1)];
  return [...Object.keys(RECORDED).map(recorded), ...[1, 3, 5].map(full), ...range(20).map(reuse)];
}

export function sweepEvenings(quick) {
  if (quick) return [full(1), reuse(1)];
  return [...range(10).map(full), ...range(6).map(reuse)];
}

/** The plans fitGroup is asked about. */
export const FIT_EVENINGS = [recorded('default'), full(1)];

/** A fresh input of the engine; without work it uses its own default. */
export function inputOf({ name, kind, seed }, work) {
  const spec = kind === 'recorded' ? RECORDED[name] : null;
  const { reservations } = spec
    ? { reservations: spec.reservations() }
    : (kind === 'full' ? fullEvening : reuseEvening)(seed);
  const env = makeEnv({ zones: DEFAULT_ZONES, ...spec?.p }, reservations);
  return { reservations, tables: [], env, sim: SIM, limits: LIMITS, work, seed: 1 };
}

const asked = (p, t, d = 120) => ({ id: 1000, n: 'New', t, d, p, r: '', sh: 'A' });

/** Groups to try, smallest first, to find one that fits and one that does not. */
export function probes() {
  const sizes = [2, 3, 4, 6, 8, 10, 12, 16, 20, 30, 40, 60, 80];
  return ['20:30', '22:00', '23:30'].flatMap((t) => sizes.map((p) => asked(p, t)));
}

/** Seeded random questions: mostly small groups, any time of the evening. */
export function randomQuestions(count) {
  const rnd = seeded(4111);
  const pick = (n) => Math.floor(rnd() * n);
  return Array.from({ length: count }, () => {
    const p = rnd() < 0.8 ? 2 + pick(7) : 9 + pick(12);
    return asked(p, hhmm(toMinutes(SIM.open) + 15 * pick(13)), 60 + 15 * pick(7));
  });
}
