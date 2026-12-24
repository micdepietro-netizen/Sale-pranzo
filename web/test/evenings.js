// Evenings to plan, the same for every run.
import { readFileSync } from 'node:fs';
import { hhmm, toMinutes } from '../src/core/format.js';
import { checkEvening } from '../src/evening/check.js';
import { ROOMS } from '../src/plan/rooms.js';
import { seeded } from '../src/reservations/generate.js';
import { rdist } from '../src/core/geometry.js';
import { layoutFromText } from '../src/state/layouttext.js';
import { geometry } from '../src/tables/geom.js';
import { MODULE, rectOf } from '../src/tables/shape.js';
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

/** Plans kept here for good: those of the golden tests are recorded again when the engine changes. */
function recorded(name) {
  const saved = JSON.parse(readFileSync(new URL(`recorded/${name}.json`, import.meta.url), 'utf8')).layout;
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

/**
 * A small evening with a full solution by construction: 2 to 8 modules in lines,
 * whose tables are used again, joined and split while each group finds its seats.
 * @returns {{reservations:object[],stock:number,solution:object[]}} solution: the
 *   records that seat everyone with at most 4 moves a group, verified by checkEvening
 */
export function joinEvening(seed) {
  const sizes = seeded(seed * 7 + 3);
  let stock;
  let wanted;
  for (let attempt = 0; attempt < 20000; attempt++) {
    // Some sizes can hardly ever be reached: after a while others are drawn.
    if (attempt % 500 === 0) {
      stock = 2 + Math.floor(sizes() * 7);
      wanted = 3 + Math.floor(sizes() * (Math.min(12, 2 + stock * 2) - 2));
    }
    const built = joinAttempt(seeded(seed * 100003 + attempt), stock, wanted);
    if (!built) continue;
    const env = makeEnv({}, built.reservations);
    const out = checkEvening(built.solution, built.reservations, env, SIM, { stock, maxMoves: 4 });
    if (!out.warnings.length && out.moves.length) return { ...built, stock };
  }
  throw new Error(`no join evening for seed ${seed}`);
}

const SIM = { open: '19:30', reset: 20 };

/** One try of joinEvening: null when the lines did not take enough groups or were never joined or split. */
function joinAttempt(rnd, stock, wanted) {
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const reservations = [];
  const solution = [];
  // Rows or columns of parts; a part is a table of n modules, `pos` cm along its line.
  const lines = [];
  for (let left = stock; left > 0;) {
    const n = left <= 4 && rnd() < 0.6 ? left : Math.min(left, int(1, 4));
    left -= n;
    const vertical = rnd() < 0.3;
    const room = ROOMS[int(0, 2)];
    const parts = [];
    let pos = 0;
    for (let k = n; k > 0;) {
      const m = Math.min(k, rnd() < 0.55 ? 1 : int(1, 4));
      parts.push({ pos, n: m, ready: -Infinity });
      pos += m * MODULE + 135 + 5 * int(0, 3);
      k -= m;
    }
    lines.push({ vertical, x: room.x + 5 * int(10, 60), y: room.y + 5 * int(10, 130), parts });
  }
  const record = (line, part, fields) => ({
    x: line.vertical ? line.x : line.x + part.pos,
    y: line.vertical ? line.y + part.pos : line.y,
    sh: 'I',
    k: part.n,
    a: 0,
    rot: line.vertical && part.n > 1 ? 1 : 0,
    mir: 0,
    h: [1, 1],
    in: 1,
    p: null,
    ...(part.s !== undefined && { s: part.s }),
    ...fields,
  });
  /** A new group on the part, once the previous one is ready. */
  const seat = (line, part) => {
    const free = Number.isFinite(part.ready) ? Math.ceil(part.ready / 5) * 5 + 5 * [0, 0, 0, 1, 2, 4][int(0, 5)] : 0;
    const from = Math.max(1170 + 15 * int(0, 2), free);
    const d = 45 + 15 * int(0, 4);
    const id = reservations.length + 1;
    const p = part.n === 1 ? [2, 3, 4, 4][int(0, 3)] : 2 * part.n + 2 - int(0, 1);
    reservations.push({ id, n: 'G' + id, p, t: hhmm(from), d, r: '', sh: 'A' });
    if (part.held !== undefined) {
      solution.push(record(line, part, { p: part.held, e: part.ready }));
      part.s = part.ready;
    }
    part.held = id;
    part.ready = from + d + SIM.reset;
  };
  const close = (line, part, at) => solution.push(record(line, part, { p: part.held ?? null, e: at }));
  const full = () => reservations.length >= wanted;

  let changes = 0;
  for (const line of lines) for (const part of line.parts) if (!full() && rnd() < 0.85) seat(line, part);
  for (let tries = 0; !full() && tries < 60; tries++) {
    const line = lines[int(0, lines.length - 1)];
    const { parts } = line;
    const i = int(0, parts.length - 1);
    const part = parts[i];
    const u = rnd();
    if (u < 0.25) {
      if (part.ready < 1380) seat(line, part);
    } else if (u < 0.65 && parts.length > 1) {
      // Join a run of parts around one that stays.
      const m = Math.min(parts.length, int(2, 3));
      const a = int(0, parts.length - m);
      const run = parts.slice(a, a + m);
      const at = Math.max(...run.map((q) => q.ready));
      if (!Number.isFinite(at) || at > 1380) continue;
      const anchor = int(0, m - 1);
      const start = run[anchor].pos - MODULE * run.slice(0, anchor).reduce((s, q) => s + q.n, 0);
      let n = 0;
      let far = 0;
      let moved = 0;
      for (const q of run) {
        const to = start + n * MODULE;
        far = Math.max(far, Math.abs(q.pos - to));
        if (q.pos !== to) moved += q.n;
        n += q.n;
      }
      if (far > 200 || moved > 4 || n > 6) continue;
      run.forEach((q) => close(line, q, at));
      const joined = { pos: start, n, ready: at, s: at };
      parts.splice(a, m, joined);
      seat(line, joined);
      changes++;
    } else if (part.n > 1) {
      // Split a table: one half slides 135 cm away, to the side that has room.
      const at = part.ready;
      if (!Number.isFinite(at) || at > 1380) continue;
      const a = int(1, part.n - 1);
      const b = part.n - a;
      const prev = parts[i - 1];
      const next = parts[i + 1];
      const right = next ? next.pos - (part.pos + part.n * MODULE) - 135 : Infinity;
      const left = prev ? part.pos - (prev.pos + prev.n * MODULE) - 135 : Infinity;
      let at0;
      let at1;
      if (right >= 135 && b <= 4) [at0, at1] = [part.pos, part.pos + a * MODULE + 135];
      else if (left >= 135 && a <= 4) [at0, at1] = [part.pos - 135, part.pos + a * MODULE];
      else continue;
      close(line, part, at);
      const halves = [
        { pos: at0, n: a, ready: at, s: at },
        { pos: at1, n: b, ready: at, s: at },
      ];
      parts.splice(i, 1, ...halves);
      seat(line, halves[0]);
      if (!full() && rnd() < 0.9) seat(line, halves[1]);
      changes++;
    }
  }
  if (!full() || !changes) return null;
  for (const line of lines) for (const part of line.parts) solution.push(record(line, part, { p: part.held ?? null }));
  // Lines off the floor or on each other fail the checks anyway: said here, it costs far less.
  if (misplaced(solution)) return null;
  return { reservations, solution };
}

/** Whether a table leaves the rooms, or two that stand together are closer than the seat gap. */
function misplaced(records) {
  const rects = records.map((t) => ({ t, rect: rectOf(t) }));
  const inside = ({ rect: [x, y, w, h] }) =>
    ROOMS.some((R) => x >= R.x && y >= R.y && x + w <= R.x + R.w && y + h <= R.y + R.h);
  const together = (a, b) => (a.s ?? -Infinity) < (b.e ?? Infinity) && (b.s ?? -Infinity) < (a.e ?? Infinity);
  return (
    !rects.every(inside) ||
    rects.some((a, i) => rects.slice(i + 1).some((b) => together(a.t, b.t) && rdist(a.rect, b.rect) < 45))
  );
}
