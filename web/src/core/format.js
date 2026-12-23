// Testo per le pagine.

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Rende un testo sicuro da inserire in HTML o SVG. */
export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ENTITIES[c]);
}

/** "20:30" → minuti dalla mezzanotte. */
export function toMinutes(s) {
  const [h, m] = String(s).split(':').map(Number);
  return h * 60 + (m || 0);
}

/** Minuti dalla mezzanotte → "20:30" (oltre la mezzanotte ricomincia da 00). */
export function hhmm(min) {
  const m = Math.round(min);
  return String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
}

/** Data e ora brevi, come 20/12 16:08. */
export function shortDateTime(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Numero con la virgola decimale. */
export function decimal(n, digits) {
  return n.toFixed(digits).replace('.', ',');
}
