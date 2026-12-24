// Evenings to plan, the same for every run.
import { readFileSync } from 'node:fs';
import { hhmm, toMinutes } from '../src/core/format.js';
import { seeded } from '../src/reservations/generate.js';
import { layoutFromText } from '../src/state/layouttext.js';
import { geometry } from '../src/tables/geom.js';
import { makeEnv } from './helpers.js';

/** Groups that all arrive at 20:30 for two hours, about 145 people. */
export function fullEvening(seed) {
  const rnd = seeded(seed * 104729 + 3);
  const size = () => {
    const u = rnd();
    if (u < 0.3) return 2;
    if (u < 0.65) return rnd() < 0.35 ? 3 : 4;
    if (u < 0.88) return 5 + Math.floor(rnd() * 4);
    return 9 + Math.floor(rnd() * 8);
  };
  const reservations = [];
  for (let s = 0; s < 145;) {
    const p = size();
    reservations.push({
      id: reservations.length + 1,
      n: 'G' + (reservations.length + 1),
      t: '20:30',
      d: 120,
      p,
      r: '',
      sh: 'A',
    });
    s += p;
  }
  return { reservations };
}

function recorded(name) {
  const saved = JSON.parse(
    readFileSync(new URL(`../tests/golden/results/${name}.json`, import.meta.url), 'utf8'),
  ).layout;
  return layoutFromText(JSON.stringify(saved.layout ?? saved));
}

/**
 * Two groups one after the other on each table of a recorded plan (the default
 * one for odd seeds), so that a plan seating everyone exists.
 * @returns {{reservations:object[],base:object[]}} base is the recorded plan
 */
export function reuseEvening(seed) {
  const base = recorded(seed % 2 ? 'default-17-groups-127-people' : 'generated-evening-seed-7');
  const rnd = seeded(seed * 7919 + 1);
  /** A multiple of 5 between from and to, both included. */
  const step = (from, to) => from + 5 * Math.floor(rnd() * ((to - from) / 5 + 1));
  const reservations = [];
  const add = (seats, t, d) => {
    const id = reservations.length + 1;
    const p = Math.max(2, seats - Math.floor(rnd() * 2));
    reservations.push({ id, n: 'G' + id, t: hhmm(t), d, p, r: '', sh: 'A' });
  };
  for (const { n } of geometry(base, makeEnv())) {
    const first = step(toMinutes('19:30'), toMinutes('20:30'));
    const long = step(60, 90);
    add(n, first, long);
    add(n, first + long + 20 + step(0, 30), step(60, 120));
  }
  return { reservations, base };
}

/** Few tables for mixed times: many groups stay out. The stock goes with the evening. */
export function tightEvening(seed) {
  const rnd = seeded(seed * 2341 + 5);
  const count = 8 + Math.floor(rnd() * 9);
  const reservations = Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    n: 'G' + (i + 1),
    p: 2 + Math.floor(rnd() * 7),
    t: hhmm(toMinutes('19:30') + 15 * Math.floor(rnd() * 13)),
    d: 45 + 15 * Math.floor(rnd() * 6),
    r: '',
    sh: 'A',
  }));
  return { reservations, stock: 4 + Math.floor(rnd() * 6) };
}

/** 3 to 8 groups of 12 to 50 people, all arriving at 20:30 for two hours. */
export function largeEvening(seed) {
  const rnd = seeded(seed * 65537 + 11);
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const reservations = Array.from({ length: int(3, 8) }, (_, i) => ({
    id: i + 1,
    n: 'G' + (i + 1),
    t: '20:30',
    d: 120,
    p: int(12, 50),
    r: '',
    sh: 'A',
  }));
  return { reservations };
}
