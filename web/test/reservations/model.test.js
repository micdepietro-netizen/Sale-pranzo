import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  durationFor,
  formatReservations,
  newReservation,
  parseReservations,
  sortReservations,
} from '../../src/reservations/model.js';

test('typical duration by group size', () => {
  assert.deepEqual([2, 4, 5, 8, 9, 30].map(durationFor), [120, 120, 150, 150, 180, 180]);
});

test('parse the pasted list', () => {
  let id = 10;
  const list = parseReservations(
    'Colombo;20:30;28;150;q;L;si;2\nRossi\t8:15\t4\nintestazione;ora;persone\n\nNeri;21:00;x;;Z;W;forse;9',
    () => id++,
  );
  assert.deepEqual(list, [
    { id: 10, n: 'Colombo', t: '20:30', p: 28, d: 150, r: 'Q', sh: 'L', cap: 'si', tv: 2 },
    { id: 11, n: 'Rossi', t: '08:15', p: 4, d: 120, r: '', sh: 'A', cap: '', tv: 1 },
    { id: 12, n: 'Neri', t: '21:00', p: 2, d: 120, r: '', sh: 'A', cap: '', tv: 6 },
  ]);
});

test('format and parse round trip', () => {
  const list = [{ id: 1, n: 'Sara', t: '20:30', p: 23, d: 180, r: 'R', sh: 'U', cap: 'no', tv: 1 }];
  assert.equal(formatReservations(list), 'Sara;20:30;23;180;R;U;no;1');
  assert.deepEqual(
    parseReservations(formatReservations(list), () => 1),
    list,
  );
  assert.equal(formatReservations([{ n: 'A', t: '20:00', p: 2, d: 120, r: '' }]), 'A;20:00;2;120;;A;;1');
});

test('sort by time, name, people or room', () => {
  const list = () => [
    { n: 'bianchi', t: '21:00', p: 4, r: 'S' },
    { n: 'Azzini', t: '20:30', p: 35, r: '' },
    { n: 'Colombo', t: '20:30', p: 28, r: 'Q' },
  ];
  const names = (l) => l.map((r) => r.n);
  const room = (r) => (r.r ? 'SRQ'.indexOf(r.r) : 9);
  assert.deepEqual(names(sortReservations(list(), 'ora', room)), ['Azzini', 'Colombo', 'bianchi']);
  assert.deepEqual(names(sortReservations(list(), 'nome', room)), ['Azzini', 'bianchi', 'Colombo']);
  assert.deepEqual(names(sortReservations(list(), 'persone', room)), ['Azzini', 'Colombo', 'bianchi']);
  assert.deepEqual(names(sortReservations(list(), 'sala', room)), ['bianchi', 'Colombo', 'Azzini']);
  assert.deepEqual(names(sortReservations(list(), 'altro', room)), ['bianchi', 'Azzini', 'Colombo']);
});

test('a new reservation', () => {
  assert.deepEqual(newReservation(7), { id: 7, n: 'Nuova', t: '20:30', p: 2, d: 120, r: '', sh: 'A' });
});
