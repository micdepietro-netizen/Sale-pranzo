import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze, countWarnings } from '../../src/checks/analyze.js';
import { makeEnv, table } from '../helpers.js';

const warnings = (ts, env, light = true) => analyze(ts, env, light).V;

test('a well placed table has no warnings', () => {
  const env = makeEnv();
  const a = analyze([table({ x: 1800, y: 1000 })], env);
  assert.deepEqual(a.V, [[]]);
  assert.deepEqual(a.msgs, []);
  assert.equal(countWarnings(a), 0);
  assert.ok(a.main && a.acc);
});

test('outside a room or over a wall', () => {
  const env = makeEnv();
  assert.deepEqual(warnings([table({ x: 10, y: 10 })], env)[0], ['Fuori sala o sopra un muro']);
  assert.ok(warnings([table({ x: 920, y: 300 })], env)[0].includes('Fuori sala o sopra un muro'));
});

test('free zone', () => {
  const env = makeEnv({ zones: [[75, 75, 210, 440]] });
  assert.ok(warnings([table({ x: 150, y: 200 })], env)[0].includes('Occupa una zona da lasciare libera'));
});

test('chairs too close to the wall', () => {
  const env = makeEnv();
  assert.deepEqual(warnings([table({ x: 400, y: 120 })], env)[0], [
    'Sedie a meno di 30 cm dal muro: dietro non si passa',
  ]);
  assert.deepEqual(warnings([table({ x: 400, y: 120 })], makeEnv({ wallc: 0 }))[0], []);
});

test('overlap and narrow passage', () => {
  const env = makeEnv();
  const over = warnings([table({ x: 400, y: 300 }), table({ x: 440, y: 300 })], env);
  assert.deepEqual(over, [['Sovrapposto a S2'], ['Sovrapposto a S1']]);
  const narrow = warnings([table({ x: 400, y: 300 }), table({ x: 600, y: 300 })], env);
  assert.deepEqual(narrow, [['Solo 30 cm di passaggio verso S2'], ['Solo 30 cm di passaggio verso S1']]);
  const ok = warnings([table({ x: 400, y: 300 }), table({ x: 615, y: 300 })], env);
  assert.deepEqual(ok, [[], []], '45 cm between chairs is enough');
});

test('touching tables are one table: no passage check between them', () => {
  const env = makeEnv();
  assert.deepEqual(warnings([table({ x: 400, y: 300 }), table({ x: 480, y: 300 })], env), [[], []]);
});

test('reservation checks: seats and rooms', () => {
  const res = [{ id: 1, n: 'Rossi', p: 10 }];
  const env = makeEnv({}, res);
  const V = warnings([table({ x: 400, y: 300, p: 1 })], env);
  assert.deepEqual(V[0], ['Rossi: servono 10 posti, ce ne sono 4']);
  const split = warnings([table({ x: 400, y: 300, k: 2, p: 1 }), table({ x: 1800, y: 1000, k: 2, p: 1 })], env);
  assert.ok(split[0].includes('I tavoli di Rossi sono in sale diverse'));
  assert.ok(split[0].includes('Rossi: servono 10 posti, ce ne sono 12 su 2 tavoli') === false);
  assert.deepEqual(warnings([table({ x: 400, y: 300, p: 99 })], env)[0], [], 'unknown reservation is ignored');
});

test('doors open: Rettangolare and Quadrata count as one room', () => {
  const res = [{ id: 1, n: 'Festa', p: 8 }];
  const ts = [table({ x: 1200, y: 300, p: 1 }), table({ x: 1800, y: 1000, p: 1 })];
  assert.ok(warnings(ts, makeEnv({}, res))[0].includes('I tavoli di Festa sono in sale diverse'));
  assert.deepEqual(warnings(ts, makeEnv({ doors: true }, res))[0], []);
});

test('a table in front of the Rettangolare entrance cuts the aisle', () => {
  const a = analyze([table({ x: 1260, y: 495, k: 1 })], makeEnv());
  assert.deepEqual(a.msgs, [
    'La corsia da 90 cm dall’ingresso Rettangolare non arriva in Saletta',
    'La corsia da 90 cm dall’ingresso Rettangolare non arriva in Rettangolare',
  ]);
});

test('an entrance narrower than the aisle', () => {
  const a = analyze([], makeEnv({ main: 120 }));
  assert.deepEqual(a.msgs, ['Ingresso Rettangolare: meno di 120 cm liberi']);
});

test('a table is unreachable when no passage of the required width gets near it', () => {
  const a = analyze([table({ x: 400, y: 300 })], makeEnv({ side: 450 }));
  assert.deepEqual(a.V[0], ['Non raggiungibile con un passaggio da 450 cm']);
});

test('party rules skip the entrance aisle check', () => {
  const env = makeEnv({ party: true });
  const a = analyze([table({ x: 1260, y: 495, k: 1 })], env);
  assert.deepEqual(a.msgs, []);
});
