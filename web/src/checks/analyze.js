// Controlli della pianta: tavoli fuori sala o sovrapposti, zone libere
// occupate, sedie troppo vicine al muro, posti mancanti, passaggi stretti,
// corsia dagli ingressi e tavoli non raggiungibili.
import { bbox, inter } from '../core/geometry.js';
import { edt, flood } from '../core/distance.js';
import { G, N, cells, sumR } from '../core/grid.js';
import { ENTRANCES, ROOMS } from '../plan/rooms.js';
import { accessWidth, roomGroup, seatGap, wallClearance } from '../plan/rules.js';
import { footprintGap, geometry, modulesOverlap, tooCloseToWall } from '../tables/geom.js';
import { rectOf } from '../tables/shape.js';

/**
 * @typedef {object} Analysis
 * @property {import('../tables/geom.js').TableGeom[]} g geometria dei tavoli
 * @property {string[][]} V    avvisi di ogni tavolo
 * @property {string[]} msgs   avvisi generali
 * @property {Uint8Array} [main] celle percorribili con la corsia principale
 * @property {Uint8Array} [acc]  celle percorribili con il passaggio minimo
 */

/**
 * Controlla i tavoli. Con light=true salta i passaggi su griglia, più lenti,
 * e restituisce solo geometria e avvisi dei singoli tavoli.
 * @param {object[]} tables
 * @param {{p: object, floor: object, zones: number[][], resById: (id:number)=>object|undefined}} env
 * @returns {Analysis}
 */
export function analyze(tables, env, light = false) {
  const { p, floor } = env;
  const g = geometry(tables, env);
  const V = tables.map(() => []);
  const msgs = [];
  const gap = seatGap(p);
  const access = accessWidth(p);

  tables.forEach((_, i) => {
    if (g[i].r < 0 || g[i].m.some((m) => sumR(floor.notRoomP[g[i].r], m) > 0)) V[i].push('Fuori sala o sopra un muro');
    if ((env.zones || []).some((z) => g[i].fp.some((r) => inter(r, z) > 0)))
      V[i].push('Occupa una zona da lasciare libera');
  });

  const wc = wallClearance(p);
  if (wc) {
    tables.forEach((_, i) => {
      if (g[i].r >= 0 && g[i].ch.some((z) => tooCloseToWall(z, g[i].r, wc, floor))) {
        V[i].push(`Sedie a meno di ${wc} cm dal muro: dietro non si passa`);
      }
    });
  }

  const byParty = {};
  tables.forEach((t, i) => {
    if (t.p != null) (byParty[t.p] = byParty[t.p] || []).push(i);
  });
  for (const [id, ids] of Object.entries(byParty)) {
    const rs = env.resById(+id);
    if (!rs) continue;
    if (new Set(ids.map((i) => roomGroup(g[i].r, p))).size > 1) {
      ids.forEach((i) => V[i].push(`I tavoli di ${rs.n} sono in sale diverse`));
    }
    const total = ids.reduce((s, i) => s + g[i].n, 0);
    if (total < rs.p) {
      const where = ids.length > 1 ? ` su ${ids.length} tavoli` : '';
      ids.forEach((i) => V[i].push(`${rs.n}: servono ${rs.p} posti, ce ne sono ${total}${where}`));
    }
  }

  // Taken once: the pairs would ask for each rectangle over and over.
  const rects = tables.map(rectOf);
  for (let i = 0; i < tables.length; i++) {
    for (let j = i + 1; j < tables.length; j++) {
      if (inter(rects[i], rects[j]) > 0 && modulesOverlap(g[i].m, g[j].m)) {
        V[i].push('Sovrapposto a ' + g[j].id);
        V[j].push('Sovrapposto a ' + g[i].id);
        continue;
      }
      if (g[i].grp === g[j].grp) continue;
      const d = footprintGap(g[i].fp, g[j].fp, g[i].bb, g[j].bb, gap);
      if (d < gap - 0.01) {
        const m = Math.max(0, Math.round(d));
        V[i].push(`Solo ${m} cm di passaggio verso ${g[j].id}`);
        V[j].push(`Solo ${m} cm di passaggio verso ${g[i].id}`);
      }
    }
  }
  if (light) return { g, V, msgs };

  const blocked = new Uint8Array(N);
  for (let c = 0; c < N; c++) blocked[c] = floor.free[c] ? 0 : 1;
  g.forEach((x) => x.fp.forEach((r) => cells(r, (c) => (blocked[c] = 1))));
  const d = edt(blocked);
  const needMain = (p.main / 2 / G) ** 2;
  const needAccess = (access / 2 / G) ** 2;
  const passMain = new Uint8Array(N);
  const passAccess = new Uint8Array(N);
  for (let c = 0; c < N; c++) {
    if (!blocked[c]) {
      passMain[c] = d[c] >= needMain;
      passAccess[c] = d[c] >= needAccess;
    }
  }
  const main = flood(passMain, floor.seeds);
  if (!p.party) {
    ENTRANCES.forEach((D, k) => {
      if (!floor.seeds[k].some((c) => passMain[c])) {
        msgs.push(`Ingresso ${D.name}: meno di ${p.main} cm liberi`);
        return;
      }
      const reached = flood(passMain, [floor.seeds[k]]);
      for (const r of D.reach) {
        const R = ROOMS[r];
        let ok = false;
        cells([R.x, R.y, R.w, R.h], (c) => {
          if (reached[c]) ok = true;
        });
        if (!ok) msgs.push(`La corsia da ${p.main} cm dall'ingresso ${D.name} non arriva in ${R.name}`);
      }
    });
  }
  const acc = flood(passAccess, floor.seeds);
  const groups = {};
  g.forEach((x, i) => (groups[x.grp] = groups[x.grp] || []).push(i));
  const e = access / 2 + 10;
  for (const ids of Object.values(groups)) {
    const b = bbox(ids.flatMap((i) => g[i].fp));
    let ok = false;
    cells([b[0] - e, b[1] - e, b[2] + 2 * e, b[3] + 2 * e], (c) => {
      if (acc[c]) ok = true;
    });
    if (!ok) ids.forEach((i) => V[i].push(`Non raggiungibile con un passaggio da ${access} cm`));
  }
  return { g, V, msgs, main, acc };
}

/** Numero totale di avvisi. */
export function countWarnings(a) {
  return a.V.reduce((s, v) => s + v.length, 0) + a.msgs.length;
}
