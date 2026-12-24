import assert from 'node:assert/strict';
import { test } from 'node:test';
import { edt, flood } from '../../src/core/distance.js';
import { H, N, W, cells } from '../../src/core/grid.js';
import { seeded } from '../../src/reservations/generate.js';

test('edt is the squared distance to the nearest blocked cell', () => {
  const block = new Uint8Array(N);
  block[10 * W + 10] = 1;
  const d = edt(block);
  assert.equal(d[10 * W + 10], 0);
  assert.equal(d[10 * W + 13], 9);
  assert.equal(d[14 * W + 13], 25);
});

test('edt with two blockers picks the nearer one', () => {
  const block = new Uint8Array(N);
  block[0] = 1;
  block[W - 1] = 1;
  const d = edt(block);
  assert.equal(d[2], 4);
  assert.equal(d[W - 3], 4);
});

/** The general transform on both axes, one line at a time: what edt has to equal. */
function plainEdt(block) {
  const line = (f) => {
    const n = f.length;
    const v = [0];
    const z = [-Infinity, Infinity];
    let k = 0;
    for (let q = 1; q < n; q++) {
      let s;
      for (;;) {
        const p = v[k];
        s = (f[q] + q * q - (f[p] + p * p)) / (2 * q - 2 * p);
        if (s <= z[k] && k > 0) k--;
        else break;
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    k = 0;
    return f.map((_, q) => {
      while (z[k + 1] < q) k++;
      return (q - v[k]) ** 2 + f[v[k]];
    });
  };
  const o = new Float64Array(N);
  for (let x = 0; x < W; x++) {
    line(Array.from({ length: H }, (_, y) => (block[y * W + x] ? 0 : 1e20))).forEach((d, y) => (o[y * W + x] = d));
  }
  for (let y = 0; y < H; y++) o.set(line(Array.from(o.subarray(y * W, (y + 1) * W))), y * W);
  return o;
}

test('edt equals the general transform to the last bit, also with empty columns', () => {
  const rnd = seeded(9);
  const int = (n) => Math.floor(rnd() * n);
  const some = new Uint8Array(N);
  for (let k = 0; k < 8; k++) cells([int(2400), int(1600), 5 + int(300), 5 + int(300)], (c) => (some[c] = 1));
  const dots = new Uint8Array(N);
  for (let k = 0; k < 5; k++) dots[int(N)] = 1;
  const noise = Uint8Array.from({ length: N }, () => (rnd() < 0.3 ? 1 : 0));
  for (const block of [new Uint8Array(N), new Uint8Array(N).fill(1), some, dots, noise]) {
    assert.ok(Buffer.from(edt(block).buffer).equals(Buffer.from(plainEdt(block).buffer)));
  }
});

test('flood follows passable cells in four directions only', () => {
  const pass = new Uint8Array(N);
  for (let i = 0; i < 5; i++) pass[i] = 1; // a row
  pass[W + 6] = 1; // diagonal to nothing reachable
  const m = flood(pass, [[0]]);
  assert.deepEqual([...m.slice(0, 6)], [1, 1, 1, 1, 1, 0]);
  assert.equal(m[W + 6], 0);
  const blocked = flood(pass, [[W * 2]]);
  assert.equal(
    blocked.reduce((a, b) => a + b, 0),
    0,
    'a blocked start reaches nothing',
  );
});

test('flood goes up and down', () => {
  const pass = new Uint8Array(N);
  pass[W * 5 + 5] = pass[W * 6 + 5] = pass[W * 4 + 5] = 1;
  const m = flood(pass, [[W * 5 + 5]]);
  assert.equal(m[W * 6 + 5] + m[W * 4 + 5], 2);
});
