// The gestures on the plan, driven on a stand-in for the drawing.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { restore } from '../../src/state/restore.js';
import { applyView } from '../../src/sync/apply.js';
import { toDoc } from '../../src/sync/doc.js';
import { ctx, rebuildFloor } from '../../src/ui/context.js';
import { bindPlan, press } from '../../src/ui/plan/pointer.js';
import { busy } from '../../src/ui/view.js';

let frames = [];
globalThis.requestAnimationFrame = (run) => frames.push(run);
globalThis.cancelAnimationFrame = () => (frames = []);
const paint = () => frames.splice(0).forEach((run) => run());

const table = (x, id) => ({ x, y: 800, k: 2, h: [1, 1], p: null, id });
let refreshes;

beforeEach(() => {
  ctx.S = restore({ tables: [table(1500, 'a'), table(1800, 'b'), table(2100, 'c')], res: [] });
  rebuildFloor();
  ctx.sel = -1;
  ctx.history = new ctx.history.constructor();
  refreshes = [];
  ctx.refresh = (light = false) => refreshes.push(light);
});

/** A drawing where a screen pixel is a centimeter. */
function drawing() {
  const listeners = {};
  const svg = {
    addEventListener: (type, listener) => (listeners[type] = listener),
    removeEventListener: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture: () => {},
    focus: () => {},
  };
  bindPlan(svg, () => ({ camera: { x: 0, y: 0, k: 1 }, area: {} }));
  const send = (type, x, y, i, pointerId = 1) => {
    const node = i === undefined ? null : { dataset: { index: String(i) }, focus: () => {} };
    const target = { closest: (s) => (s === '[data-table]' ? node : null) };
    listeners[type]({
      type,
      pointerId,
      pointerType: 'mouse',
      button: 0,
      clientX: x,
      clientY: y,
      target,
      preventDefault() {},
    });
  };
  return {
    down: (x, y, i, id) => send('pointerdown', x, y, i, id),
    move: (x, y) => {
      send('pointermove', x, y);
      paint();
    },
    up: (x, y) => send('pointerup', x, y),
  };
}

const places = () => ctx.S.tables.map((t) => [t.id, t.x]);

test('a drag back to where it started ends with the full calculation', () => {
  const plan = drawing();
  plan.down(1820, 820, 1);
  plan.move(1920, 820);
  plan.move(1820, 820);
  plan.up(1820, 820);
  assert.equal(refreshes.at(-1), false);
  assert.ok(ctx.history.empty, 'nothing to undo');
});

/** What another device does, as the page receives it. */
function remote(change, what) {
  const view = toDoc(ctx.S, () => 'new');
  change(view);
  applyView(ctx.S, view, what && { t: new Set(what), r: new Set() });
}

for (const [name, change, what] of [
  ['removes a table before it', (view) => delete view.t.a, ['a']],
  ['adds a table', (view) => (view.t.d = table(1500, 'd')), ['d']],
  ['replaces the dragged one', (view) => (view.t.b.lock = 1), ['b']],
  ['sends everything again', (view) => delete view.t.a, null],
]) {
  test(`the drag goes on when another device ${name}`, () => {
    const plan = drawing();
    plan.down(1820, 820, 1);
    plan.move(1850, 820);
    remote(change, what);
    const count = ctx.S.tables.length;
    plan.move(1900, 820);
    plan.up(1900, 820);
    assert.equal(ctx.S.tables.find((t) => t.id === 'b').x, 1880);
    assert.equal(refreshes.at(-1), false);
    // Undo takes the move back and nothing of what the other device did.
    const before = ctx.history.pop();
    assert.equal(before.length, count);
    assert.equal(before.find((t) => t.id === 'b').x, 1800);
  });
}

test('the drag ends when another device removes the dragged table', () => {
  const plan = drawing();
  plan.down(1820, 820, 1);
  plan.move(1850, 820);
  remote((view) => delete view.t.b, ['b']);
  for (const x of [1900, 1930, 1960]) plan.move(x, 820);
  plan.up(1960, 820);
  assert.deepEqual(places(), [
    ['a', 1500],
    ['c', 2100],
  ]);
  // The next gesture works.
  plan.down(2120, 820, 1);
  plan.move(2170, 820);
  plan.up(2170, 820);
  assert.deepEqual(places(), [
    ['a', 1500],
    ['c', 2150],
  ]);
});

test('a finger lifted right after the dragged table is gone leaves nothing pressed', () => {
  const plan = drawing();
  plan.down(1820, 820, 1);
  plan.move(1850, 820);
  remote((view) => delete view.t.b, ['b']);
  plan.up(1850, 820);
  assert.equal(press.value, null);
});

test('a calculation that starts during a drag leaves nothing to undo', () => {
  const plan = drawing();
  plan.down(1820, 820, 1);
  plan.move(1870, 820);
  busy.value = { progress: null };
  plan.up(1870, 820);
  busy.value = null;
  assert.ok(ctx.history.empty);
  assert.deepEqual(refreshes, [true]);
});

test('a second finger during a drag: the move is sent and can be undone', () => {
  const plan = drawing();
  const seen = [];
  ctx.refresh = (light = false) => seen.push([light, press.value]);
  plan.down(1820, 820, 1);
  plan.move(1870, 820);
  plan.down(2500, 820, undefined, 2);
  assert.deepEqual(seen.at(-1), [false, 'held'], 'the last calculation is not one of a drag');
  assert.ok(!ctx.history.empty);
});
