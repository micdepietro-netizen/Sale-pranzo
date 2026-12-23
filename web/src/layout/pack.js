// Disposizione automatica dei tavoli per le prenotazioni.
//
// Prova più varianti (tavoli più o meno grandi, corsie più o meno lontane
// dai muri, ricerca per righe o per colonne) e tiene la migliore: più
// persone sistemate, meno avvisi, meno gruppi divisi oltre il richiesto.
import { edt } from '../core/distance.js';
import { G, N, cells, prefix } from '../core/grid.js';
import { inter } from '../core/geometry.js';
import { zoneMask } from '../plan/floor.js';
import { QUADRATA, ROOMS, roomIndex } from '../plan/rooms.js';
import { accessWidth, fillOrder, roomGroup, roomGroups, seatGap } from '../plan/rules.js';
import { analyze, countWarnings } from '../checks/analyze.js';
import { geometry } from '../tables/geom.js';
import { roomOfTable } from '../tables/place.js';
import { reserveAisles } from './aisles.js';
import { findPosition } from './findpos.js';
import { rowCapacity, rowsY } from './rows.js';
import { orientations, split, tableSpecs } from './specs.js';

/** Tempo massimo per sistemare un gruppo, e per il giro di scambi. */
export const GROUP_TIME_MS = 30000;
export const SWAP_TIME_MS = 5000;

/** Posti stimati in una sala, per scartare subito i gruppi che non ci stanno: un posto ogni 0,9 m². */
export function roughCapacity(rooms, zones) {
  return rooms.reduce((total, r) => {
    const R = ROOMS[r];
    let area = R.w * R.h;
    (zones || []).forEach((z) => (area -= inter(z, [R.x, R.y, R.w, R.h])));
    return total + area / 9000;
  }, 0);
}

/** Prenotazioni da sistemare, prima quelle con i tavoli più grandi. */
export function partiesOf(reservations) {
  return reservations
    .filter((r) => +r.p > 0)
    .map((r) => ({
      id: r.id,
      r,
      p: +r.p,
      tv: Math.max(1, Math.min(+r.p, +r.tv || 1)),
      room: roomIndex(r.r),
    }))
    .sort((a, b) => Math.ceil(b.p / b.tv) - Math.ceil(a.p / a.tv) || b.p - a.p);
}

const copyTable = (t) => ({ ...t, h: [...t.h] });

/**
 * Dispone i tavoli.
 * @param {object[]} reservations prenotazioni
 * @param {object[]} tables       tavoli attuali: restano solo quelli bloccati
 * @param {object} env            p, floor, zones, order, resById
 * @param {object} [hooks]        progress(0..1), pause() tra un tentativo e l'altro, now()
 * @returns {Promise<{tables: object[], missing: number[], split: [number, number][]}>}
 */
export async function packParties(reservations, tables, env, hooks = {}) {
  const pause = hooks.pause || (() => Promise.resolve());
  const now = hooks.now || (() => performance.now());
  const progress = hooks.progress || (() => {});
  const { p } = env;
  const gap = seatGap(p);
  const order = fillOrder(env.order, ROOMS);
  const parties = partiesOf(reservations);
  const locked = tables.filter((t) => t.lock);
  const lockedIds = new Set(locked.map((t) => t.p).filter((x) => x != null));
  const lockedGeom = geometry(locked, env);
  const todo = parties.filter((q) => !lockedIds.has(q.id));
  const zones = zoneMask(env.zones);
  const variants = 8;
  let best = null;
  let step = 0;

  outer: for (const maxPerTable of [26, 20]) {
    for (const lean of [4, 0]) {
      const reserved = reserveAisles(env, lean);
      const blocked = ROOMS.map((_, r) => {
        const m = new Uint8Array(N);
        for (let c = 0; c < N; c++) m[c] = env.floor.notRoom[r][c] || reserved[c] || zones[c];
        return prefix(m);
      });
      for (const scan of [0, 4]) {
        const ts = locked.map(copyTable);
        const fps = lockedGeom.map((x) => [x.fp, x.bb]);
        const missing = [];
        const splitList = [];
        const occ = new Uint8Array(N);
        fps.forEach((f) => f[0].forEach((q) => cells(q, (c) => (occ[c] = 1))));
        const nearMask = () => {
          if (!occ.some((v) => v)) return null;
          const d = edt(occ);
          const lim = ((gap - 5) / G) ** 2;
          const m = new Uint8Array(N);
          for (let c = 0; c < N; c++) m[c] = d[c] < lim ? 1 : 0;
          return prefix(m);
        };
        let occupied = nearMask();
        const rebuild = () => {
          occ.fill(0);
          fps.forEach((f) => f[0].forEach((z) => cells(z, (c) => (occ[c] = 1))));
          occupied = nearMask();
        };

        const place = async (q) => {
          const rooms =
            q.room >= 0
              ? order
                  .filter((r) => roomGroup(r, p) === roomGroup(q.room, p))
                  .sort((a, b) => (b === q.room) - (a === q.room))
              : order;
          const groups = roomGroups(rooms, p);
          if (!groups.some((G2) => roughCapacity(G2, env.zones) >= q.p)) return false;
          const n1 = Math.max(q.tv, Math.ceil(q.p / maxPerTable));
          const t0 = now();
          const nMax = Math.max(n1, Math.min(n1 + 6, Math.floor(q.p / 6)));
          for (const G2 of groups) {
            for (let n = n1; n <= nMax; n++) {
              const parts = split(q.p, n);
              const specs = parts.map((pp) => tableSpecs({ ...q.r, p: pp }, p));
              if (
                G2.includes(QUADRATA) &&
                p.rows &&
                Math.ceil(q.p / n) > rowCapacity(p) &&
                Math.ceil(q.p / nMax) <= rowCapacity(p)
              ) {
                continue;
              }
              const n0 = ts.length;
              let ok = true;
              for (const [k, pp] of parts.entries()) {
                let got = null;
                if (now() - t0 > GROUP_TIME_MS) {
                  ok = false;
                  break;
                }
                for (const r of G2) {
                  if (r === QUADRATA && p.rows) {
                    const rows = rowsY(p);
                    for (const sp of specs[k].filter((x) => x.sh === 'I')) {
                      const f = findPosition({ ...sp, h: [...sp.h], rot: 0, mir: 0, p: q.id, pp }, r, env, {
                        blocked: blocked[r],
                        placed: fps,
                        occupied,
                        rows,
                      });
                      if (f) {
                        got = f;
                        break;
                      }
                    }
                  }
                  if (!got) {
                    for (const sp of specs[k]) {
                      let cand = null;
                      for (const [rot, mir] of orientations(sp)) {
                        const f = findPosition({ ...sp, h: [...sp.h], rot, mir, p: q.id, pp }, r, env, {
                          blocked: blocked[r],
                          placed: fps,
                          order: scan,
                          occupied,
                        });
                        const before =
                          f &&
                          (!cand ||
                            (scan & 4
                              ? f[0].x - cand[0].x || f[0].y - cand[0].y
                              : f[0].y - cand[0].y || f[0].x - cand[0].x) < 0);
                        if (before) cand = f;
                      }
                      if (cand) {
                        got = cand;
                        break;
                      }
                    }
                  }
                  if (got) break;
                }
                if (!got) {
                  ok = false;
                  break;
                }
                ts.push(got[0]);
                fps.push([got[1], got[2]]);
                got[1].forEach((z) => cells(z, (c) => (occ[c] = 1)));
                occupied = nearMask();
              }
              if (ok) {
                const i = splitList.findIndex((x) => x[0] === q.id);
                if (i >= 0) splitList.splice(i, 1);
                if (n > q.tv) splitList.push([q.id, n]);
                return true;
              }
              ts.length = n0;
              fps.length = n0;
              rebuild();
              await pause();
            }
          }
          return false;
        };

        for (const q of todo) if (!(await place(q))) missing.push(q.id);

        // Scambi: per far posto a un gruppo rimasto fuori, toglie un gruppo già sistemato e lo rimette dopo.
        const swap0 = now();
        for (const mid of [...missing]) {
          const q = todo.find((x) => x.id === mid);
          if (!q || now() - swap0 > SWAP_TIME_MS || (+q.p >= 40 && ts.length === locked.length)) continue;
          const placedIds = [...new Set(ts.filter((t) => !t.lock && t.p != null).map((t) => t.p))];
          for (const gid of placedIds) {
            if (now() - swap0 > SWAP_TIME_MS) break;
            const other = todo.find((x) => x.id === gid);
            if (!other) continue;
            const saved = [ts.slice(), fps.slice(), splitList.slice()];
            for (let j = ts.length - 1; j >= 0; j--) {
              if (ts[j].p === gid) {
                ts.splice(j, 1);
                fps.splice(j, 1);
              }
            }
            rebuild();
            if ((await place(q)) && (await place(other))) {
              missing.splice(missing.indexOf(mid), 1);
              break;
            }
            ts.splice(0, ts.length, ...saved[0]);
            fps.splice(0, fps.length, ...saved[1]);
            splitList.splice(0, splitList.length, ...saved[2]);
            rebuild();
          }
        }

        // Riparazione: sposta i tavoli con avvisi; se non trova posto, toglie il gruppo.
        let a = analyze(ts, env);
        for (let round = 0; round < 3 && a.V.some((v) => v.length); round++) {
          const bad = ts.map((t, i) => (a.V[i].length && !t.lock ? i : -1)).filter((i) => i >= 0);
          if (!bad.length) break;
          const i = bad[0];
          const t = ts[i];
          const rest = ts.filter((_, j) => j !== i);
          const ra = analyze(rest, env);
          const restFps = rest.map((_, j) => [ra.g[j].fp, ra.g[j].bb]);
          const e = accessWidth(p) / 2 + 10;
          const accept = (_u, _fp, bb) => {
            let ok = false;
            cells([bb[0] - e, bb[1] - e, bb[2] + 2 * e, bb[3] + 2 * e], (c) => {
              if (ra.acc[c]) ok = true;
            });
            return ok;
          };
          const here = roomOfTable(t, p.merge);
          const rooms = here >= 0 ? order.filter((r) => roomGroup(r, p) === roomGroup(here, p)) : order;
          let got = null;
          for (const r of rooms) {
            for (const [rot, mir] of orientations(t)) {
              const f = findPosition({ ...t, rot, mir }, r, env, {
                blocked: blocked[r],
                placed: restFps,
                order: scan,
                accept,
              });
              if (f) {
                got = f;
                break;
              }
            }
            if (got) break;
          }
          if (got) ts[i] = got[0];
          else {
            const id = t.p;
            for (let j = ts.length - 1; j >= 0; j--) if (ts[j].p === id && !ts[j].lock) ts.splice(j, 1);
            if (!missing.includes(id)) missing.push(id);
          }
          a = analyze(ts, env);
        }

        const seated = [...new Set(ts.map((t) => t.p).filter((x) => x != null && !missing.includes(x)))].reduce(
          (s, id) => s + (+env.resById(id)?.p || 0),
          0,
        );
        const extraSplit = splitList.reduce((t, [id, n]) => t + 3 * (n - (todo.find((x) => x.id === id)?.tv || 1)), 0);
        const score = seated * 100 - countWarnings(a) - extraSplit;
        if (!best || score > best.score) {
          best = { score, tables: ts, missing, split: splitList.filter(([id]) => !missing.includes(id)) };
        }
        progress(++step / variants);
        await pause();
        if (!missing.length && !countWarnings(a)) break outer;
      }
    }
  }
  return { tables: best.tables, missing: best.missing, split: best.split };
}
