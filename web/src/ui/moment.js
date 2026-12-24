// The one minute of the evening that Pianta and Serata show: the one chosen, or
// else the present one, which moves by itself. And what every screen needs about
// the evening, built once for each change.
import { signal } from '@preact/signals';
import { toMinutes } from '../core/format.js';
import { nowOf } from '../evening/clock.js';
import { eveningOf } from '../evening/evening.js';
import { ctx, env } from './context.js';

/** The chosen minute, with the evening it was chosen for; null follows the present. */
const picked = signal(null);
/** The minutes as they were when a table was taken, while it is dragged. */
let held = null;

/** A drag starts or ends: under a finger the minute shown does not change. */
export function holdMinute(on) {
  held = on ? { now: presentMinute(), at: shownMinute() } : null;
  if (!on) clock.value = clock.peek() + 1;
}

/** Moves when the present minute may have changed: read it to be drawn again. */
const clock = signal(0);

const MINUTE = 60000;

/** Whether the evening has anything that depends on the time: one without looks as before. */
export const isTimed = ({ sim, tables, res }) =>
  !!sim.date ||
  tables.some((t) => t.s !== undefined || t.e !== undefined) ||
  res.some((r) => r.arr != null || r.left != null);

const evening = () => `${ctx.S.sim.date ?? ''}|${ctx.S.name}`;

/** The minute chosen for the evening on screen, or null. */
export function pickedMinute() {
  const p = picked.value;
  return p && p.of === evening() ? p.at : null;
}

/** The present minute on the scale of the evening, or null when it is of another day or has no date. */
export function presentMinute(time = new Date()) {
  void clock.value;
  if (held) return held.now;
  return nowOf(ctx.S.sim.date, ctx.S.sim.open, time);
}

export const shownMinute = () => held?.at ?? pickedMinute() ?? presentMinute() ?? (toMinutes(ctx.S.sim.open) || 0);

/** Chooses a minute; the present one is followed again as it moves. */
export function choose(at) {
  picked.value = at === presentMinute() ? null : { at, of: evening() };
}

export function followPresent() {
  picked.value = null;
}

/** Once a minute, and when the page comes back to the front. */
export function watchClock() {
  const tick = () => (clock.value = clock.peek() + 1);
  const next = () =>
    setTimeout(
      () => {
        tick();
        next();
      },
      MINUTE - (Date.now() % MINUTE) + 50,
    );
  next();
  for (const type of ['focus', 'pageshow']) addEventListener(type, tick);
  document.addEventListener('visibilitychange', tick);
}

let built;
/** eveningOf for the evening on screen, the same one until something changes. */
export function eveningNow() {
  const { S, A, version } = ctx;
  if (built?.S !== S || built.version !== version) {
    const names = A.g.map((g) => g.id);
    built = { S, version, evening: eveningOf(S.tables, S.res, env(), S.sim, names) };
  }
  return built.evening;
}
