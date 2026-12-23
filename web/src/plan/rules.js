// Le regole di spazio in vigore, ricavate dalle impostazioni.

/** Passaggio minimo tra le sedie di due tavoli. */
export function seatGap(p) {
  return p.party ? p.frow : p.seat;
}

/** Larghezza minima per raggiungere un tavolo. */
export function accessWidth(p) {
  return p.party ? p.fside : p.side || p.seat;
}

/** Spazio da lasciare dietro le sedie contro il muro. */
export function wallClearance(p) {
  return p.wallc || 0;
}

/** Larghezza della corsia dagli ingressi. */
export function mainAisle(p) {
  return p.party ? Math.max(p.frow, p.fside) : p.main;
}

/**
 * Gruppo di sale che contano come una sola: Saletta e Rettangolare con
 * merge, Rettangolare e Quadrata con le porte aperte.
 */
export function roomGroup(r, p) {
  if (r < 0) return r;
  let g = r;
  if (p.merge && g === 1) g = 0;
  if (p.doors && (r === 2 || r === 1)) g = p.merge ? 0 : 1;
  if (p.doors && p.merge && r === 0) g = 0;
  return g;
}

/** Raggruppa le sale, nell'ordine dato, in gruppi di sale collegate. */
export function roomGroups(rooms, p) {
  const out = [];
  for (const r of rooms) {
    const g = roomGroup(r, p);
    let G = out.find((x) => x.g === g);
    if (!G) out.push((G = { g, rooms: [] }));
    G.rooms.push(r);
  }
  return out.map((x) => x.rooms);
}

/** Ordine di riempimento delle sale, come indici. */
export function fillOrder(order, rooms) {
  return order.split('').map((k) => rooms.findIndex((R) => R.k === k));
}

/** The largest group that one table takes. */
export const MAX_PER_TABLE = 26;

/** Shapes the engine tries for a table, the best first. */
export const SPECS = 3;
