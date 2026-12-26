// One tap marks a table, two close together open its card. Every action on the
// plan takes the mark away; only a drag of the marked table keeps it.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import liveHelpers from './live.cjs';

const { nothingToClose } = liveHelpers;
const { fingers, launch, openApp, openCard } = browserHelpers;

// Taller than most: the card leaves the other tables and some plan in sight.
const PHONE = { viewport: { width: 412, height: 1142 }, device: { hasTouch: true, isMobile: true } };
const TABLET = { viewport: { width: 1280, height: 800 }, device: { hasTouch: true, isMobile: true } };
const MOUSE = { viewport: { width: 1300, height: 1000 } };
const TOUCH = [PHONE, TABLET];
const ALL = [PHONE, TABLET, MOUSE];
/** On a wide screen the card darkens the plan, which then takes no touch: tablecard.test.js. */
const darkens = (options) => options !== PHONE;

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const at = (x, y, o) => ({ x, y, k: 2, h: [1, 1], p: null, ...o });
const TABLES = [at(1600, 800, { k: 1 }), at(1850, 800, { k: 1 })];

const table = (page, id) => page.locator(`[data-table="${id}"]`);
const card = (page) => page.getByRole('dialog', { name: 'Tavolo libero' });
const marked = (page) =>
  page.locator('[data-table][aria-pressed="true"]').evaluateAll((all) => all.map((e) => e.dataset.table));
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')).tables);
const view = (page) => page.locator('.plan > g').getAttribute('style');
const frame = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 30))));
const settled = async (page) => {
  await frame(page);
  await page.waitForFunction(() => document.getAnimations().every((a) => a.animationName === 'problem-pulse'));
};
const middle = async (page, id) => {
  const b = await table(page, id).locator('.top').boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
/** Longer than two taps may be apart to count as a double tap: there is nothing to wait for. */
const later = (page) => page.waitForTimeout(400);
/** The plan point under a screen point. */
const planAt = (page, p) =>
  page.locator('.plan > g').evaluate((g, p) => {
    const at = new DOMPoint(p.x, p.y).matrixTransform(g.getScreenCTM().inverse());
    return [at.x, at.y];
  }, p);
/** A spot of the drawing with nothing on it, above the sheet of a phone. */
const empty = (options) => (options === PHONE ? { x: 30, y: 300 } : { x: 330, y: 600 });

async function app(options, tables = TABLES) {
  const opened = await openApp(browser, {
    ...options,
    init: [(s) => localStorage.setItem('simSale2', s), JSON.stringify({ tables, res: [] })],
  });
  const { page } = opened;
  if (options === PHONE) await page.getByRole('button', { name: /^Quadrata/ }).click();
  await settled(page);
  const mouse = options === MOUSE;
  const touch = mouse ? null : await fingers(page);
  const tap = async (p) => {
    if (mouse) await page.mouse.click(p.x, p.y);
    else await touch.tap(p);
    await settled(page);
  };
  const double = async (p) => {
    if (mouse) await page.mouse.dblclick(p.x, p.y);
    else await touch.doubleTap(p);
    await settled(page);
  };
  const drag = async (from, dx, dy) => {
    const to = { x: from.x + dx, y: from.y + dy };
    if (mouse) {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 6 });
      await page.mouse.up();
    } else await touch.drag(from, to);
    await settled(page);
  };
  const where = `${options.viewport.width}`;
  return { ...opened, touch, tap, double, drag, where };
}

const done = async ({ errors, context }) => {
  assert.deepEqual(errors, []);
  await context.close();
};

test('one tap marks a table, and again: no card, and the view and the tools stay', async () => {
  for (const options of ALL) {
    const a = await app(options);
    const { page, tap, where } = a;
    const before = await view(page);
    const tools = await page.locator('.dock .tools').boundingBox();
    for (const id of ['Q1', 'Q1', 'Q2']) {
      await tap(await middle(page, id));
      assert.deepEqual(await marked(page), [id], where);
      assert.equal(await card(page).count(), 0, where);
      await later(page);
    }
    assert.equal(await view(page), before, where);
    assert.deepEqual(await page.locator('.dock .tools').boundingBox(), tools, where);
    // On a tablet the panel on the right is the one of no table touched.
    if (options !== PHONE) assert.equal(await page.getByRole('region', { name: 'Come disporli' }).count(), 1, where);
    await tap(empty(options));
    assert.deepEqual(await marked(page), [], where);
    await done(a);
  }
});

test('a double tap opens the card, of a table marked or not; its own table keeps it open', async () => {
  for (const options of ALL) {
    const a = await app(options);
    const { page, tap, double, where } = a;
    await double(await middle(page, 'Q1'));
    assert.equal(await card(page).count(), 1, where);
    assert.deepEqual(await marked(page), ['Q1'], where);
    await later(page);
    await tap(await middle(page, 'Q1'));
    await later(page);
    await double(await middle(page, 'Q1'));
    assert.equal(await card(page).count(), 1, where);
    await card(page).getByRole('button', { name: 'Chiudi' }).click();
    await card(page).waitFor({ state: 'detached' });
    assert.deepEqual(await marked(page), [], where);
    await settled(page);
    await tap(await middle(page, 'Q2'));
    await later(page);
    await double(await middle(page, 'Q2'));
    assert.equal(await card(page).count(), 1, where);
    await done(a);
  }
});

test('a tap on another table marks it and closes the card, leaving the view', async () => {
  for (const options of ALL) {
    const a = await app(options);
    const { page, tap, double, where } = a;
    await double(await middle(page, 'Q1'));
    const before = await view(page);
    const spot = await middle(page, 'Q2');
    await tap(spot);
    if (darkens(options)) {
      assert.deepEqual(await marked(page), ['Q1'], where);
      assert.equal(await card(page).count(), 1, where);
      assert.equal(await view(page), before, where);
      await done(a);
      continue;
    }
    assert.deepEqual(await marked(page), ['Q2'], where);
    assert.equal(await card(page).count(), 0, where);
    assert.equal(await view(page), before, where);
    // Two taps, but on two tables.
    await later(page);
    await tap(await middle(page, 'Q1'));
    await tap(await middle(page, 'Q2'));
    assert.equal(await card(page).count(), 0, where);
    await done(a);
  }
});

test('a marked table is dragged at once, stays marked and opens nothing', async () => {
  for (const options of ALL) {
    const a = await app(options);
    const { page, tap, drag, where } = a;
    await tap(await middle(page, 'Q1'));
    for (const x of [-60, 40]) {
      const before = (await saved(page))[0];
      await drag(await middle(page, 'Q1'), x, 0);
      assert.notEqual((await saved(page))[0].x, before.x, where);
      assert.deepEqual(await marked(page), ['Q1'], where);
      assert.equal(await card(page).count(), 0, where);
    }
    // A press that moved is no first tap of two.
    await tap(await middle(page, 'Q1'));
    assert.equal(await card(page).count(), 0, where);
    await done(a);
  }
});

test('a drag right after a tap is a drag, and a cancelled press keeps two taps apart', async () => {
  for (const options of TOUCH) {
    const a = await app(options);
    const { page, touch, drag, where } = a;
    const spot = await middle(page, 'Q1');
    await touch.tap(spot);
    await drag(spot, 40, 0);
    assert.equal(await card(page).count(), 0, where);
    assert.deepEqual(await marked(page), ['Q1'], where);
    const next = await middle(page, 'Q1');
    await touch.tap(next);
    await touch.start(next);
    await touch.cancel();
    await touch.tap(next);
    await settled(page);
    assert.equal(await card(page).count(), 0, where);
    await done(a);
  }
});

test('with a mouse a table not marked is dragged and left marked, without card', async () => {
  const a = await app(MOUSE);
  const { page, tap, drag } = a;
  await tap(await middle(page, 'Q1'));
  const before = (await saved(page))[1];
  await drag(await middle(page, 'Q2'), -60, 0);
  assert.notEqual((await saved(page))[1].x, before.x);
  assert.deepEqual(await marked(page), ['Q2']);
  assert.equal(await card(page).count(), 0);
  await done(a);
});

test('the card of a table stays open while the table is dragged', async () => {
  for (const options of [PHONE]) {
    const a = await app(options);
    const { page, double, drag, where } = a;
    await double(await middle(page, 'Q1'));
    const before = (await saved(page))[0];
    await drag(await middle(page, 'Q1'), -60, 0);
    assert.notEqual((await saved(page))[0].x, before.x, where);
    assert.equal(await card(page).count(), 1, where);
    assert.deepEqual(await marked(page), ['Q1'], where);
    await done(a);
  }
});

test('moving the plan takes the mark away and closes the card, without a jump', async () => {
  // The long one only fits drawn smaller, with its card open.
  const long = at(1800, 800, { sh: 'L', k: 6, a: 3, rot: 1 });
  for (const options of ALL) {
    for (const [from, tables] of [
      ['empty', TABLES],
      ['table', TABLES],
      ['empty', [long]],
    ]) {
      if (darkens(options)) continue;
      const a = await app(options, tables);
      const { page, double, drag } = a;
      const where = `${a.where} ${from} ${tables.length}`;
      await double(tables === TABLES ? await middle(page, 'Q1') : await moduleOf(page, long));
      const start = from === 'empty' ? empty(options) : await middle(page, 'Q2');
      const under = await planAt(page, start);
      const scale = await page.locator('.plan > g').evaluate((g) => g.getScreenCTM().a);
      await drag(start, 30, 20);
      assert.deepEqual(await marked(page), [], where);
      assert.equal(await card(page).count(), 0, where);
      const now = await planAt(page, { x: start.x + 30, y: start.y + 20 });
      now.forEach((v, i) => assert.ok(Math.abs(v - under[i]) * scale < 4, `${where}: ${v}, not ${under[i]}`));
      await done(a);
    }
  }
});

function moduleOf(page, t) {
  return page.locator('.plan > g').evaluate(
    (g, [x, y]) => {
      const p = new DOMPoint(x, y).matrixTransform(g.getScreenCTM());
      return { x: p.x, y: p.y };
    },
    [t.x + 40, t.y + 40],
  );
}

test('two fingers, on the plan or ending a drag, take the mark away', async () => {
  for (const options of TOUCH) {
    for (const dragging of darkens(options) ? [true] : [false, true]) {
      const a = await app(options);
      const { page, touch, tap, double, where } = a;
      if (dragging) await tap(await middle(page, 'Q1'));
      else await double(await middle(page, 'Q1'));
      const e = empty(options);
      const two = (d) => [
        { x: e.x + 100 - d, y: e.y, id: 1 },
        { x: e.x + 100 + d, y: e.y, id: 2 },
      ];
      let first = two(30)[0];
      if (dragging) {
        const from = await middle(page, 'Q1');
        await touch.start(from);
        first = { x: from.x - 40, y: from.y, id: 1 };
        await touch.move(first);
        await frame(page);
        assert.deepEqual(await marked(page), ['Q1'], where);
      } else await touch.start(first);
      const second = two(30)[1];
      await touch.start(first, second);
      for (const d of [15, 30]) await touch.move(first, { ...second, x: second.x + d });
      await touch.end();
      await settled(page);
      assert.deepEqual(await marked(page), [], where);
      assert.equal(await card(page).count(), 0, where);
      if (dragging) assert.notEqual((await saved(page))[0].x, TABLES[0].x, where);
      await done(a);
    }
  }
});

test('the wheel, a trackpad pinch, a room button and a double tap on the plan take the mark away', async () => {
  const actions = {
    wheel: [ALL, ({ page }) => page.mouse.wheel(0, -200)],
    pinch: [
      [TABLET, MOUSE],
      async ({ page }) => {
        await page.keyboard.down('Control');
        await page.mouse.wheel(0, -10);
        await page.keyboard.up('Control');
      },
    ],
    room: [[PHONE], ({ page }) => page.getByRole('button', { name: /^Saletta/ }).click()],
    double: [ALL, ({ double }, options) => double(empty(options))],
  };
  for (const [what, [sizes, act]] of Object.entries(actions)) {
    for (const options of sizes) {
      for (const open of darkens(options) ? [false] : [false, true]) {
        // With its card a phone has no room buttons over a table drawn smaller.
        const a = await app(options);
        const { page, tap, double } = a;
        const where = `${a.where} ${what} ${open}`;
        await (open ? double : tap)(await middle(page, 'Q1'));
        const e = empty(options);
        await page.mouse.move(e.x, e.y);
        await act(a, options);
        await settled(page);
        assert.deepEqual(await marked(page), [], where);
        assert.equal(await card(page).count(), 0, where);
        await done(a);
      }
    }
  }
});

test('the wheel or a key between two clicks keeps them apart', async () => {
  const a = await app(MOUSE);
  const { page } = a;
  const spot = await middle(page, 'Q1');
  for (const act of [() => page.keyboard.press('Shift'), () => page.mouse.wheel(0, 0)]) {
    await later(page);
    await page.mouse.click(spot.x, spot.y);
    await act();
    await page.mouse.click(spot.x, spot.y);
    assert.equal(await card(page).count(), 0);
  }
  await done(a);
});

test('keys: Enter and space open the card, the arrows and Escape work on a marked table', async () => {
  for (const options of ALL) {
    const a = await app(options);
    const { page, tap, where } = a;
    await tap(await middle(page, 'Q1'));
    const before = (await saved(page))[0];
    await page.keyboard.press('ArrowRight');
    assert.equal((await saved(page))[0].x, before.x + 5, where);
    assert.deepEqual(await marked(page), ['Q1'], where);
    assert.equal(await card(page).count(), 0, where);
    await page.keyboard.press('Escape');
    assert.deepEqual(await marked(page), [], where);
    for (const key of ['Enter', ' ']) {
      await table(page, 'Q1').press(key);
      await settled(page);
      assert.equal(await card(page).count(), 1, where);
      await page.keyboard.press('Escape');
      await card(page).waitFor({ state: 'detached' });
    }
    await done(a);
  }
});

test('back with a table marked is back with nothing open, and undo takes its drag back', async () => {
  const a = await app(PHONE);
  const { page, tap, drag } = a;
  await tap(await middle(page, 'Q1'));
  await nothingToClose(page);
  await drag(await middle(page, 'Q1'), -60, 0);
  await page.getByRole('button', { name: 'Annulla' }).click();
  assert.equal((await saved(page))[0].x, TABLES[0].x);
  await done(a);
});

test('a tap on a table closes the sheet of the options on a phone', async () => {
  const a = await app(PHONE);
  const { page, tap, drag } = a;
  await page.getByRole('button', { name: 'Opzioni per disporre' }).click();
  const sheet = page.getByRole('dialog', { name: 'Come disporli' });
  await sheet.waitFor();
  // The sheet is tall: the plan is pushed up until the table is above it.
  await drag({ x: 300, y: 420 }, 0, -250);
  const q = await middle(page, 'Q1');
  await tap(q);
  assert.equal(await sheet.count(), 0);
  assert.deepEqual(await marked(page), ['Q1']);
  await done(a);
});

test('a double click opens the card by the shared helper', async () => {
  const a = await app(MOUSE);
  await openCard(table(a.page, 'Q2'));
  assert.equal(await card(a.page).count(), 1);
  await done(a);
});
