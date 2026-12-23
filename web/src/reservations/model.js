// Prenotazioni: durata tipica, testo da incollare e copiare, ordinamento.

/** Durata tipica in minuti secondo il numero di persone. */
export function durationFor(people) {
  return people <= 4 ? 120 : people <= 8 ? 150 : 180;
}

const SHAPES = ['A', 'I', 'L', 'U'];
const ROOM_KEYS = ['S', 'R', 'Q'];

/**
 * Legge le righe "nome;ora;persone;durata;sala;forma;capotavola;tavoli"
 * (anche separate da tabulazioni). Le righe senza ora valida sono saltate.
 * nextId() fornisce gli id nuovi.
 */
export function parseReservations(text, nextId) {
  const rows = text
    .split(/\r?\n/)
    .map((l) => l.split(/[;\t]/))
    .filter((a) => a.length >= 3 && /\d/.test(a[1]));
  return rows.map((a) => {
    const p = +a[2] || 2;
    const room = (a[4] || '').trim().toUpperCase().slice(0, 1);
    const shape = (a[5] || '').trim().toUpperCase();
    const cap = (a[6] || '').trim().toLowerCase();
    return {
      id: nextId(),
      n: a[0].trim(),
      t: a[1].trim().padStart(5, '0'),
      p,
      d: +a[3] || durationFor(p),
      r: ROOM_KEYS.includes(room) ? room : '',
      sh: SHAPES.includes(shape) ? shape : 'A',
      cap: ['si', 'no'].includes(cap) ? cap : '',
      tv: Math.max(1, Math.min(6, +a[7] || 1)),
    };
  });
}

/** Testo delle prenotazioni, nello stesso formato letto da parseReservations. */
export function formatReservations(list) {
  return list.map((r) => [r.n, r.t, r.p, r.d, r.r, r.sh || 'A', r.cap || '', r.tv || 1].join(';')).join('\n');
}

/**
 * Ordina le prenotazioni sul posto: ora, nome, persone o sala.
 * roomOf(r) dà l'indice della sala occupata o richiesta (9 se nessuna).
 */
export function sortReservations(list, key, roomOf) {
  const name = (a, b) => String(a.n).localeCompare(String(b.n), 'it', { sensitivity: 'base' });
  const people = (a, b) => (+b.p || 0) - (+a.p || 0);
  const cmp = {
    ora: (a, b) => String(a.t).localeCompare(String(b.t)) || String(a.n).localeCompare(String(b.n), 'it'),
    nome: name,
    persone: people,
    sala: (a, b) => roomOf(a) - roomOf(b) || people(a, b),
  }[key];
  if (cmp) list.sort(cmp);
  return list;
}

/** Una prenotazione nuova, da mettere in cima all'elenco. */
export function newReservation(id) {
  return { id, n: 'Nuova', t: '20:30', p: 2, d: 120, r: '', sh: 'A' };
}
