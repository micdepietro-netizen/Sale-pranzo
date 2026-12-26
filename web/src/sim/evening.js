// Simulazione della serata minuto per minuto: i gruppi arrivano, aspettano
// un tavolo libero, mangiano e se ne vanno; il tavolo resta in riassetto.
import { eveningMinutes, toMinutes } from '../core/format.js';
import { ROOMS, roomIndex } from '../plan/rooms.js';
import { fillOrder } from '../plan/rules.js';
import { readTime } from '../reservations/model.js';

/**
 * @param {object[]} tables
 * @param {import('../checks/analyze.js').Analysis} analysis
 * @param {object[]} reservations
 * @param {{open:string,last:string,close:string,reset:number|string,wait:number|string,order:string}} sim
 */
export function simulate(tables, analysis, reservations, sim) {
  const g = analysis.g;
  const open = toMinutes(sim.open);
  const last = eveningMinutes(sim.last, open);
  const closeAt = toMinutes(sim.close) < open ? toMinutes(sim.close) + 1440 : toMinutes(sim.close);
  const close0 = Math.max(closeAt, last + 30);
  const reset = +sim.reset || 0;
  const wait = +sim.wait || 0;
  const maxDuration = Math.max(0, ...reservations.map((r) => +r.d || 0));
  const close = close0 + maxDuration;
  const order = fillOrder(sim.order, ROOMS);
  const usable = tables
    .map((t, i) => {
      // Seats chosen by hand are for their group: any other finds the normal ones.
      const normal = t.manual ? g[i].sides().reduce((s, x) => s + x.normal, 0) : g[i].n;
      const bad = analysis.V[i].some((v) => v.startsWith('Sovrapp') || v.startsWith('Fuori'));
      const ok = g[i].r >= 0 && Math.max(g[i].n, normal) > 0 && !bad;
      return { i, r: g[i].r, n: g[i].n, normal, p: t.p, free: 0, ok };
    })
    .filter((t) => t.ok);
  const use = tables.map(() => []);
  // A group whose time cannot be read never arrives: it has no result.
  const arrivals = reservations
    .flatMap((r, k) => {
      const time = readTime(r.t);
      if (!time) return [];
      return {
        k,
        id: r.id,
        arr: Math.max(open, eveningMinutes(time, open)),
        p: Math.max(1, +r.p || 1),
        d: Math.max(15, +r.d || 90),
        room: roomIndex(r.r),
      };
    })
    .sort((a, b) => a.arr - b.arr || a.k - b.k);
  const out = reservations.map(() => null);

  const allocate = (q, t) => {
    const own = usable.filter((x) => x.p === q.id);
    if (own.length && own.every((x) => x.free <= t) && own.reduce((s, x) => s + x.n, 0) >= q.p) return own;
    const rooms = q.room >= 0 ? [q.room] : order;
    let best = null;
    for (const x of usable) {
      const reservedForOther = x.p != null && x.p !== q.id && arrivals.some((z) => z.id === x.p && !out[z.k]);
      const seats = x.p === q.id ? x.n : x.normal;
      if (x.free <= t && seats >= q.p && rooms.includes(x.r) && !reservedForOther) {
        const score = (seats - q.p) * 10 + rooms.indexOf(x.r) + (x.p != null ? 5 : 0);
        if (!best || score < best[0]) best = [score, x];
      }
    }
    return best && [best[1]];
  };

  const perRoom = ROOMS.map((_, k) => usable.filter((x) => x.r === k).length);
  const occ = ROOMS.map(() => []);
  const seated = [];
  const waiting = [];
  let queue = [];
  let next = 0;
  for (let t = open; t <= close; t++) {
    while (next < arrivals.length && arrivals[next].arr <= t) queue.push(arrivals[next++]);
    queue = queue.filter((q) => {
      if (t > last) {
        out[q.k] = { lost: 'oltre l’ultimo ingresso' };
        return false;
      }
      const x = allocate(q, t);
      if (x) {
        const e = t + q.d;
        x.forEach((y) => {
          y.free = e + reset;
          use[y.i].push({ s: t, e, p: x.length > 1 ? y.n : q.p, k: q.k });
        });
        out[q.k] = { s: t, e, w: t - q.arr, table: x.map((y) => g[y.i].id).join('+'), room: x[0].r };
        return false;
      }
      if (t - q.arr >= wait) {
        out[q.k] = { lost: `attesa oltre ${wait} min` };
        return false;
      }
      return true;
    });
    waiting.push(queue.reduce((s, q) => s + q.p, 0));
    ROOMS.forEach((_, k) => {
      let busy = 0;
      usable.forEach((x) => {
        if (x.r === k && use[x.i].some((u) => t >= u.s && t < u.e)) busy++;
      });
      occ[k].push(perRoom[k] ? (busy / perRoom[k]) * 100 : 0);
    });
    seated.push(
      reservations.reduce((s, r, k) => {
        const o = out[k];
        return s + (o && o.s !== undefined && t >= o.s && t < o.e ? Math.max(1, +r.p || 1) : 0);
      }, 0),
    );
  }
  // Arrivals later than the timeline itself never joined the queue.
  arrivals.slice(next).forEach((q) => (out[q.k] = { lost: 'oltre l’ultimo ingresso' }));
  let end = close0;
  use.forEach((us) => us.forEach((u) => (end = Math.max(end, u.e))));
  const length = end - open + 1;
  occ.forEach((a) => (a.length = length));
  seated.length = length;
  waiting.length = length;
  return { open, close: end, last, reset, use, out, occ, cov: seated, waitL: waiting, nT: perRoom };
}

/** Numeri riassuntivi della serata. */
export function summary(result, reservations, totalSeats) {
  const o = result.out;
  const served = o.filter((x) => x && x.s !== undefined);
  const lost = o.filter((x) => x && x.lost);
  const peopleServed = reservations.reduce((a, r, k) => a + (o[k] && o[k].s !== undefined ? +r.p : 0), 0);
  const peopleLost = reservations.reduce((a, r, k) => a + (o[k] && o[k].lost ? +r.p : 0), 0);
  const peak = Math.max(0, ...result.cov);
  return {
    served: served.length,
    lost: lost.length,
    peopleServed,
    peopleLost,
    avgWait: served.length ? served.reduce((a, x) => a + x.w, 0) / served.length : 0,
    peak,
    peakAt: result.open + result.cov.indexOf(peak),
    turnover: totalSeats ? peopleServed / totalSeats : null,
  };
}
