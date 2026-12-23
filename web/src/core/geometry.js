// Operazioni su rettangoli [x, y, larghezza, altezza] in centimetri.
// Le zone delle sedie hanno un quinto valore: il lato del tavolo
// (0 sopra, 1 destra, 2 sotto, 3 sinistra).

/** Area dell'intersezione di due rettangoli. */
export function inter(a, b) {
  const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
  return Math.max(0, w) * Math.max(0, h);
}

/** Distanza minima tra due rettangoli (0 se si toccano o si sovrappongono). */
export function rdist(a, b) {
  return Math.hypot(
    Math.max(0, a[0] - b[0] - b[2], b[0] - a[0] - a[2]),
    Math.max(0, a[1] - b[1] - b[3], b[1] - a[1] - a[3]),
  );
}

/** Due rettangoli si toccano lungo un lato, senza sovrapporsi. */
export function touch(a, b) {
  const dx = Math.max(a[0] - b[0] - b[2], b[0] - a[0] - a[2]);
  const dy = Math.max(a[1] - b[1] - b[3], b[1] - a[1] - a[3]);
  return (dx === 0 && dy < 0) || (dy === 0 && dx < 0);
}

/** Rettangolo che contiene tutti quelli dati. */
export function bbox(rects) {
  let x0 = 1e9;
  let y0 = 1e9;
  let x1 = -1e9;
  let y1 = -1e9;
  for (const r of rects) {
    x0 = Math.min(x0, r[0]);
    y0 = Math.min(y0, r[1]);
    x1 = Math.max(x1, r[0] + r[2]);
    y1 = Math.max(y1, r[1] + r[3]);
  }
  return [x0, y0, x1 - x0, y1 - y0];
}

/** Striscia larga m dietro una sedia, dalla parte opposta al tavolo. */
export function behind(z, m) {
  switch (z[4]) {
    case 0:
      return [z[0], z[1] - m, z[2], m];
    case 2:
      return [z[0], z[1] + z[3], z[2], m];
    case 3:
      return [z[0] - m, z[1], m, z[3]];
    default:
      return [z[0] + z[2], z[1], m, z[3]];
  }
}

/**
 * Segmento più corto tra due rettangoli, come [x1, y1, x2, y2, lunghezza].
 * Se si sovrappongono su un asse, il segmento passa a metà della parte comune.
 */
export function nearest(a, b) {
  const ax = a[0] + a[2];
  const ay = a[1] + a[3];
  const bx = b[0] + b[2];
  const by = b[1] + b[3];
  let x1;
  let x2;
  let y1;
  let y2;
  if (ax <= b[0]) [x1, x2] = [ax, b[0]];
  else if (bx <= a[0]) [x1, x2] = [a[0], bx];
  else x1 = x2 = (Math.max(a[0], b[0]) + Math.min(ax, bx)) / 2;
  if (ay <= b[1]) [y1, y2] = [ay, b[1]];
  else if (by <= a[1]) [y1, y2] = [a[1], by];
  else y1 = y2 = (Math.max(a[1], b[1]) + Math.min(ay, by)) / 2;
  return [x1, y1, x2, y2, Math.hypot(x2 - x1, y2 - y1)];
}
