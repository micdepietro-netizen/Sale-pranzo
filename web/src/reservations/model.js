// Prenotazioni: durata tipica, testo da incollare e copiare, ordinamento.

/** Durata tipica in minuti secondo il numero di persone. */
export function durationFor(people) {
  return people <= 4 ? 120 : people <= 8 ? 150 : 180;
}

const SHAPES = ['A', 'I', 'L', 'U'];
const ROOM_KEYS = ['S', 'R', 'Q'];

/** "20:30", "20.30", "20h30", "2030", "930", "20h" or "20" as HH:MM; null when it is not a time. */
export function readTime(written) {
  const m = /^(\d{1,2})(?:[:.,h]?(\d{2})|h)?$/i.exec(String(written).trim());
  if (!m || +m[1] > 23 || +(m[2] ?? 0) > 59) return null;
  return `${m[1].padStart(2, '0')}:${m[2] ?? '00'}`;
}

/**
 * Legge le righe "nome;ora;persone;durata;sala;forma;capotavola;tavoli"
 * (anche separate da tabulazioni). Le righe senza ora sono saltate.
 * nextId() fornisce gli id nuovi.
 * Returns { list, bad }: bad holds { row, time } for each time that cannot be
 * understood (row counts every line of the text), and then list is empty.
 */
export function parseReservations(text, nextId) {
  const rows = [];
  const bad = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const a = line.split(/[;\t]/);
    if (a.length < 3) return;
    const time = a[1].trim();
    const people = a[2].trim();
    const heading = people && !/\d/.test(time + people);
    if (!time || heading) return;
    const t = readTime(time);
    if (t) rows.push({ a, t });
    else bad.push({ row: i + 1, time });
  });
  if (bad.length) return { list: [], bad };
  const list = rows.map(({ a, t }) => {
    const p = +a[2] || 2;
    const room = (a[4] || '').trim().toUpperCase().slice(0, 1);
    const shape = (a[5] || '').trim().toUpperCase();
    const cap = (a[6] || '').trim().toLowerCase();
    return {
      id: nextId(),
      n: a[0].trim(),
      t,
      p,
      d: +a[3] || durationFor(p),
      r: ROOM_KEYS.includes(room) ? room : '',
      sh: SHAPES.includes(shape) ? shape : 'A',
      cap: ['si', 'no'].includes(cap) ? cap : '',
      tv: Math.max(1, Math.min(6, +a[7] || 1)),
    };
  });
  return { list, bad };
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
  const unread = (r) => (readTime(r.t) ? 0 : 1);
  const cmp = {
    ora: (a, b) =>
      unread(a) - unread(b) || String(a.t).localeCompare(String(b.t)) || String(a.n).localeCompare(String(b.n), 'it'),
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
