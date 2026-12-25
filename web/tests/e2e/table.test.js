// The panel of the touched table, on a phone and on a tablet, and the confirmation.
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';
import { MODULE, shape } from '../../src/tables/shape.js';
import browserHelpers from '../browser.cjs';

const { APP, fingers, launch, openApp } = browserHelpers;

const PHONE = { viewport: { width: 412, height: 892 }, device: { hasTouch: true, isMobile: true } };
const TABLET = { viewport: { width: 1280, height: 800 }, device: { hasTouch: true, isMobile: true } };
// The card of a straight table holds 250 px more of switches than it used to:
// on a screen as much taller, the plan above the sheet keeps the same room.
const TALL = { viewport: { width: 412, height: 1142 }, device: { hasTouch: true, isMobile: true } };
const TALL_SMALL = { viewport: { width: 360, height: 990 }, device: { hasTouch: true, isMobile: true } };

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const saved = (state) => ({ init: [(s) => localStorage.setItem('simSale2', s), JSON.stringify(state)] });
const at = (x, y, o) => ({ x, y, k: 2, h: [1, 1], p: null, ...o });
const one = (tables, res = []) =>
  saved({ tables, res: res.map((r, i) => ({ id: i + 1, t: '20:30', d: 120, r: '', ...r })) });

const table = (page, id) => page.locator(`[data-table="${id}"]`);
const panel = (page) => page.getByRole('dialog');
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
const first = async (page) => (await state(page)).tables[0];
const touched = (page) =>
  page.locator('[data-table][aria-pressed="true"]').evaluateAll((all) => all.map((e) => e.dataset.table));
const frame = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 30))));
const settled = async (page) => {
  await frame(page);
  await page.waitForFunction(() => document.getAnimations().length === 0);
};
const middle = async (locator) => {
  const box = await locator.locator('.top').boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
async function tap(page, locator) {
  const touch = await fingers(page);
  await touch.tap(await middle(locator));
  await settled(page);
}

/** The panel leaves the whole table visible. */
async function uncovered(page, id) {
  // Not boundingBox(), which counts the shadow of the lifted table.
  const t = await table(page, id).evaluate((e) => e.getBoundingClientRect().toJSON());
  const p = await panel(page).boundingBox();
  const apart = t.y + t.height <= p.y || t.x + t.width <= p.x;
  assert.ok(apart, `${id} ${JSON.stringify(t)} under the panel ${JSON.stringify(p)}`);
}

test('touching a table opens its panel and leaves the table in sight', async () => {
  for (const options of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, options);
    assert.equal(await panel(page).count(), 0);
    for (const id of ['Q2', 'Q6']) {
      await tap(page, table(page, id));
      const name = await table(page, id).getAttribute('aria-label');
      const [, group, people] = name.split(', ');
      assert.equal(await panel(page).count(), 1);
      assert.equal(await panel(page).getAttribute('aria-label'), group);
      const [count] = people.split(' ');
      assert.match(await panel(page).textContent(), new RegExp(`${id}.*${group}.*${count} persone alle \\d\\d:\\d\\d`));
      assert.deepEqual(await touched(page), [id]);
      await uncovered(page, id);
      // The sheet may lie over the next one.
      if (id === 'Q2' && options === PHONE) {
        await button(panel(page), 'Chiudi').click();
        // The plan slides back under the tall sheet that left: only then is Q6 where it is tapped.
        await settled(page);
      }
    }
    // The focus stays on the plan, so the keys keep working.
    assert.equal(await page.evaluate(() => document.activeElement.dataset.table), 'Q6');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('length, heads, shape, rotate, fixed, group and delete change the table', async () => {
  for (const options of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, {
      ...options,
      ...one(
        [at(1600, 800, { k: 1 }), at(1600, 1300, { p: 2 })],
        [
          { n: 'Rossi', p: 6 },
          { n: 'Bianchi <b>&', p: 4 },
        ],
      ),
    });
    await tap(page, table(page, 'Q1'));
    const sheet = panel(page);
    assert.equal(await sheet.getAttribute('aria-label'), 'Tavolo libero');
    const text = () => sheet.textContent();
    assert.match(await text(), /4 posti/);
    const less = button(sheet, 'Togli un modulo').first();
    const more = button(sheet, 'Aggiungi un modulo').first();
    assert.equal(await less.isDisabled(), true);
    await more.click();
    await more.click();
    assert.match(await text(), /240 cm/);
    assert.match(await text(), /8 posti/);
    assert.match(await sheet.getByRole('group', { name: 'Moduli' }).textContent(), /3 Moduli/);
    await less.click();
    const head = button(sheet, 'Capotavola a sinistra');
    await head.click();
    assert.equal(await head.getAttribute('aria-pressed'), 'false');
    assert.match(await text(), /5 posti/);
    assert.deepEqual([(await first(page)).k, (await first(page)).h], [2, [0, 1]]);

    const arm = () => sheet.getByRole('group', { name: /^Bracci/ });
    const inner = sheet.getByRole('switch', { name: 'Sedie anche sul lato interno' });
    const mirror = button(sheet, 'Orizzontale');
    const only = async () => [await arm().count(), await mirror.count(), await inner.count()];
    assert.deepEqual(await only(), [1, 1, 1], 'also a line, whose arm cannot be changed');
    const shape = (name) => sheet.getByRole('radiogroup', { name: 'Forma' }).getByRole('radio', { name });
    await shape('A L').click();
    assert.deepEqual(await only(), [1, 1, 1]);
    assert.equal(await arm().getAttribute('aria-label'), 'Braccio');
    await button(arm(), 'Aggiungi un modulo').click();
    assert.match(await arm().textContent(), /3 Braccio/);
    assert.equal((await first(page)).a, 3);
    await button(arm(), 'Togli un modulo').click();
    await mirror.click();
    await button(sheet, 'Ruota').click();
    await inner.click();
    assert.equal(await inner.getAttribute('aria-checked'), 'false');
    const t = await first(page);
    assert.deepEqual([t.sh, t.a, t.mir, t.rot, t.in], ['L', 2, 1, 1, 0]);
    await shape('A U').click();
    assert.deepEqual(await only(), [1, 1, 1], 'a U is mirrored too');
    assert.equal(await arm().getAttribute('aria-label'), 'Bracci');
    assert.equal((await first(page)).k, 3);
    await less.click();
    assert.equal(await less.isDisabled(), true, 'a U has at least two modules');
    // Arrows move the choice, as in any group of radios.
    await shape('A U').press('ArrowLeft');
    await shape('A L').press('ArrowLeft');
    await shape('In linea').and(page.locator('[aria-checked="true"]')).waitFor();
    assert.deepEqual(await only(), [1, 1, 1]);

    await button(sheet, 'Fissa').click();
    assert.equal(await button(sheet, 'Fissato').getAttribute('aria-pressed'), 'true');
    assert.equal((await first(page)).lock, 1);

    await button(sheet, 'Gruppo').click();
    assert.ok(await sheet.getByRole('button', { name: /^Nessuna/ }).isVisible());
    assert.match(await sheet.getByRole('button', { name: /Bianchi <b>&/ }).textContent(), /4 persone.*Q2/);
    await sheet.getByRole('button', { name: /Rossi/ }).click();
    assert.equal((await first(page)).p, 1);
    assert.equal(await sheet.getAttribute('aria-label'), 'Rossi');
    assert.match(await text(), /6 persone alle 20:30, \d+ posti/);

    await button(sheet, 'Elimina').click();
    await panel(page).waitFor({ state: 'detached' });
    assert.equal((await state(page)).tables.length, 1);
    await button(page, 'Annulla').click();
    assert.equal((await state(page)).tables.length, 2);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('the steppers stop at their limits and keep the keyboard focus', async () => {
  const { page, context, errors } = await openApp(browser, {
    ...PHONE,
    ...one([at(1600, 800, { k: 13 })]),
  });
  await tap(page, table(page, 'Q1'));
  const more = button(panel(page).getByRole('group', { name: 'Moduli' }), 'Aggiungi un modulo');
  await more.focus();
  await page.keyboard.press('Enter');
  assert.equal(await more.getAttribute('aria-disabled'), 'true');
  assert.match(await panel(page).textContent(), /1120 cm/);
  await page.keyboard.press('Enter');
  assert.equal((await first(page)).k, 14, 'a press at the limit does nothing');
  assert.equal(await more.evaluate((e) => e === document.activeElement), true);
  await page.keyboard.press('Escape');
  await panel(page).waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('head seats: in the drawing and as switches', async () => {
  for (const options of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, { ...options, ...one([at(1600, 800, { rot: 1 })]) });
    await tap(page, table(page, 'Q1'));
    const sheet = panel(page);
    const top = button(sheet, 'Capotavola in alto');
    const size = await top.boundingBox();
    assert.ok(size.width >= 44 && size.height >= 44);
    assert.equal(await top.getAttribute('aria-pressed'), 'true');
    await top.click();
    assert.equal((await first(page)).h.filter(Boolean).length, 1);
    assert.equal(await top.getAttribute('aria-pressed'), 'false');
    await top.click();
    assert.deepEqual((await first(page)).h, [1, 1]);
    {
      const bottom = sheet.getByRole('switch', { name: 'Capotavola in basso' });
      await bottom.click();
      assert.equal(await button(sheet, 'Capotavola in basso').getAttribute('aria-pressed'), 'false');
      await bottom.click();
      assert.deepEqual((await first(page)).h, [1, 1]);
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('the head seats of an L and a U have names of their own', async () => {
  for (const sh of ['L', 'U']) {
    const { page, context } = await openApp(browser, { ...PHONE, ...one([at(1600, 800, { sh, k: 3, a: 2 })]) });
    await tap(page, table(page, 'Q1'));
    const names = await panel(page)
      .getByRole('button', { name: /^Capotavola/ })
      .evaluateAll((all) => all.map((e) => e.getAttribute('aria-label')));
    assert.deepEqual(names, ['Capotavola a sinistra', 'Capotavola a destra']);
    const [a, b] = await Promise.all(names.map((n) => button(panel(page), n).boundingBox()));
    assert.ok(Math.abs(a.x - b.x) >= 44 || Math.abs(a.y - b.y) >= 44, 'the two touch areas are apart');
    await context.close();
  }
});

test('a U with two modules on the long side has no head seats', async () => {
  for (const options of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, {
      ...options,
      ...one([at(1600, 800, { sh: 'U', a: 2 })]),
    });
    await tap(page, table(page, 'Q1'));
    assert.equal(
      await panel(page)
        .getByRole('button', { name: /^Capotavola/ })
        .count(),
      0,
    );
    assert.equal(
      await panel(page)
        .getByRole('switch', { name: /^Capotavola/ })
        .count(),
      0,
    );
    assert.match(await panel(page).textContent(), /160 cm/);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('a drag on a phone leaves only the header of the sheet, then it comes back', async () => {
  const { page, context, errors } = await openApp(browser, { ...TALL, ...one([at(1600, 800)]) });
  const touch = await fingers(page);
  await tap(page, table(page, 'Q1'));
  const whole = await panel(page).boundingBox();
  const from = await middle(table(page, 'Q1'));
  const view = () => page.locator('.plan > g').getAttribute('style');
  const before = await view();
  await touch.start(from);
  await touch.move({ x: from.x, y: from.y + 40 });
  await settled(page);
  const low = await panel(page).boundingBox();
  assert.equal(low.height, whole.height);
  const heading = await panel(page).getByRole('heading').boundingBox();
  assert.ok(heading.y + heading.height <= 1142, 'the title is on screen');
  const shape = await panel(page).getByRole('radiogroup').boundingBox();
  assert.ok(shape.y >= 1142, 'the rest is not');
  assert.ok(1142 - low.y < 110, `${1142 - low.y} px left`);
  assert.equal(await view(), before, 'the plan stays still');
  // Down to where the sheet was: it must not cover the table when it is back.
  await touch.move({ x: from.x, y: 700 });
  await touch.end();
  await settled(page);
  assert.equal((await panel(page).boundingBox()).y, whole.y);
  await uncovered(page, 'Q1');
  assert.deepEqual(errors, []);
  await context.close();
});

test('X, an empty spot, Escape and the back button close and deselect', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...one([at(1600, 800)]) });
  const touch = await fingers(page);
  const open = async () => {
    // The plan slides back under the sheet that left.
    await settled(page);
    await tap(page, table(page, 'Q1'));
    assert.equal(await panel(page).count(), 1);
  };
  const closed = async () => {
    await panel(page).waitFor({ state: 'detached' });
    assert.deepEqual(await touched(page), []);
  };
  const tabs = page.locator('[role=tablist]');
  await open();
  assert.equal(await tabs.evaluate((e) => e.inert), true, 'the covered bar takes no focus');
  await button(panel(page), 'Chiudi').click();
  await closed();
  assert.equal(await tabs.evaluate((e) => e.inert), false);

  await open();
  await touch.tap({ x: 60, y: 200 });
  await closed();

  await open();
  await page.keyboard.press('Escape');
  await closed();

  await open();
  assert.equal(await page.evaluate(() => window.appBack()), true);
  await closed();
  assert.equal(await page.evaluate(() => window.appBack()), false);
  assert.deepEqual(errors, []);
  await context.close();
});

test('opened with the keyboard the panel takes the focus and gives it back', async () => {
  const { page, context, errors } = await openApp(browser, one([at(1600, 800), at(1600, 1200)]));
  const active = () =>
    page.evaluate(() => document.activeElement.dataset.table ?? document.activeElement.getAttribute('aria-label'));
  await table(page, 'Q1').focus();
  await page.keyboard.press('Enter');
  await panel(page).waitFor();
  await frame(page);
  assert.equal(await active(), 'Chiudi');
  await page.keyboard.press('Escape');
  await panel(page).waitFor({ state: 'detached' });
  await frame(page);
  assert.equal(await active(), 'Q1');

  // With the mouse the keys stay on the plan.
  await table(page, 'Q2').locator('.top').click();
  await panel(page).waitFor();
  await frame(page);
  assert.equal(await active(), 'Q2');
  await page.keyboard.press('r');
  assert.equal((await state(page)).tables[1].rot, 1);
  await table(page, 'Q1').locator('.top').click();
  assert.equal(await panel(page).count(), 1, 'another table changes the content');
  await frame(page);
  assert.equal(await active(), 'Q1');
  await page.keyboard.press('Delete');
  await panel(page).waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('crossing from phone to tablet keeps the table and moves the panel to the right', async () => {
  const { page, context, errors } = await openApp(browser, PHONE);
  await tap(page, table(page, 'Q2'));
  await page.setViewportSize(TABLET.viewport);
  await page.waitForFunction(() => document.querySelector('.shell.wide'));
  await settled(page);
  assert.deepEqual(await touched(page), ['Q2']);
  const box = await panel(page).boundingBox();
  assert.deepEqual([box.width, box.x + box.width], [308, 1264]);
  await uncovered(page, 'Q2');
  assert.deepEqual(errors, []);
  await context.close();
});

test('on a short screen the body scrolls under the header', async () => {
  const { page, context, errors } = await openApp(browser, {
    ...PHONE,
    viewport: { width: 740, height: 320 },
    ...one([at(1600, 800, { sh: 'U', k: 3, a: 2 })]),
  });
  await tap(page, table(page, 'Q1'));
  const heading = panel(page).getByRole('heading');
  const y = (await heading.boundingBox()).y;
  assert.ok(y >= 0);
  await button(panel(page), 'Elimina').scrollIntoViewIfNeeded();
  const last = await button(panel(page), 'Elimina').boundingBox();
  assert.ok(last.y + last.height <= 320);
  assert.equal((await heading.boundingBox()).y, y);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the confirmation is modal, starts on Annulla and answers', async () => {
  // Nothing in the app asks yet, so the test mounts it on the page.
  const bundle = await build({
    stdin: {
      contents: "import { ask } from './Confirm.jsx'; window.ask = ask;",
      resolveDir: path.resolve(import.meta.dirname, '../../src/ui/controls'),
    },
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    jsxImportSource: 'preact',
  });
  const { page, context, errors } = await openApp(browser, PHONE);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const question = () =>
    page.evaluate(() => {
      window.answer = window.ask({ title: 'Svuotare?', text: 'Togli tutti i tavoli.', action: 'Svuota' });
    });
  const answer = () => page.evaluate(() => window.answer);
  const dialog = page.getByRole('dialog', { name: 'Svuotare?' });
  await question();
  assert.ok(await dialog.getByText('Togli tutti i tavoli.').isVisible());
  assert.equal(await dialog.evaluate((e) => e.matches(':modal')), true);
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Annulla');
  await page.keyboard.press('Escape');
  assert.equal(await answer(), false);
  await question();
  await button(dialog, 'Annulla').click();
  assert.equal(await answer(), false);
  await question();
  await button(dialog, 'Svuota').click();
  assert.equal(await answer(), true);
  assert.equal(await page.locator('dialog').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a placed group given to a second table shows its people, never undefined', async () => {
  const { page, context, errors } = await openApp(browser, {
    ...PHONE,
    ...one([at(1600, 800, { p: 1 }), at(1600, 1300, { k: 1 })], [{ n: 'Rossi', p: 6 }]),
  });
  await tap(page, table(page, 'Q2'));
  await button(panel(page), 'Gruppo').click();
  await panel(page).getByRole('button', { name: /Rossi/ }).click();
  assert.equal((await state(page)).tables[1].p, 1);
  const text = await panel(page).textContent();
  assert.match(text, /6 persone alle 20:30, 4 posti/);
  assert.doesNotMatch(text, /undefined/);
  assert.deepEqual(errors, []);
  await context.close();
});

const SMALL = { viewport: { width: 360, height: 740 }, device: { hasTouch: true, isMobile: true } };

/** The modules of the table that a finger cannot reach, as [column, row]. */
async function hidden(page, id, t) {
  const points = shape(t).c.map(([i, j]) => [t.x + MODULE * (i + 0.5), t.y + MODULE * (j + 0.5), i, j]);
  return page.locator('.plan > g').evaluate(
    (g, [points, id]) =>
      points
        .filter(([x, y]) => {
          const p = new DOMPoint(x, y).matrixTransform(g.getScreenCTM());
          return document.elementFromPoint(p.x, p.y)?.closest('[data-table]')?.dataset.table !== id;
        })
        .map(([x, y, i, j]) => {
          const p = new DOMPoint(x, y).matrixTransform(g.getScreenCTM());
          const on = document.elementFromPoint(p.x, p.y);
          return `${i},${j} at ${Math.round(p.x)},${Math.round(p.y)} under ${on?.outerHTML.slice(0, 120)}`;
        }),
    [points, id],
  );
}

/** A tap on the first module: the middle of an L or a U may be empty floor. */
function modulePoint(page, t) {
  const [i, j] = shape(t).c[0];
  return page.locator('.plan > g').evaluate(
    (g, [x, y]) => {
      const p = new DOMPoint(x, y).matrixTransform(g.getScreenCTM());
      return { x: p.x, y: p.y };
    },
    [t.x + MODULE * (i + 0.5), t.y + MODULE * (j + 0.5)],
  );
}

async function tapModule(page, t) {
  const point = await modulePoint(page, t);
  const touch = await fingers(page);
  await touch.tap(point);
  await settled(page);
  assert.equal(await panel(page).count(), 1);
}

test('every module of a touched A L or A U table can be touched', async () => {
  const res = 'Rossi Bianchi Verdi Neri Gialli Russo Ferrari Esposito'.split(' ').map((n) => ({ n, p: 4 }));
  for (const options of [SMALL, PHONE]) {
    for (const sh of ['L', 'U']) {
      for (const y of [700, 1250]) {
        const t = at(1700, y, { sh, k: 3, a: 2 });
        const { page, context, errors } = await openApp(browser, { ...options, ...one([t], res) });
        const rooms = page.getByRole('group', { name: 'Sale', exact: true });
        const where = `${options.viewport.width} ${sh} ${y}`;
        await tapModule(page, t);
        assert.deepEqual(await hidden(page, 'Q1', t), [], where);
        await button(panel(page), 'Gruppo').click();
        await settled(page);
        assert.deepEqual(await hidden(page, 'Q1', t), [], `${where}, groups`);
        await button(panel(page), 'Chiudi').click();
        await rooms.waitFor();
        assert.deepEqual(errors, []);
        await context.close();
      }
    }
  }
});

/** Each module of the touched table with what it lies under, if anything. */
function underControls(page, t) {
  const modules = shape(t).c.map(([i, j]) => [t.x + MODULE * i, t.y + MODULE * j, `${i},${j}`]);
  return page.locator('.plan > g').evaluate(
    (g, [modules, side]) => {
      const controls = [...document.querySelectorAll('.top-row > *, .rooms, .dock .tools, .hint span, .sheet.panel')]
        .filter((e) => getComputedStyle(e).visibility !== 'hidden')
        .map((e) => [e.getAttribute('aria-label') || e.className, e.getBoundingClientRect()]);
      return modules.flatMap(([x, y, name]) => {
        const a = new DOMPoint(x, y).matrixTransform(g.getScreenCTM());
        const b = new DOMPoint(x + side, y + side).matrixTransform(g.getScreenCTM());
        const under = controls
          .filter(([, c]) => a.x < c.right - 0.5 && b.x > c.left + 0.5 && a.y < c.bottom - 0.5 && b.y > c.top + 0.5)
          .map(([what]) => what);
        if (a.x < 0 || a.y < 0 || b.x > innerWidth || b.y > innerHeight) under.push('off screen');
        return under.length ? [`${name}: ${under.join(', ')}`] : [];
      });
    },
    [modules, MODULE],
  );
}

test('a touched table lies under no control, moved aside or drawn smaller', async () => {
  const res = 'Rossi Bianchi Verdi Neri Gialli Russo Ferrari Esposito'.split(' ').map((n) => ({ n, p: 4 }));
  const cases = [
    ['Saletta', at(60, 60, { sh: 'L', k: 3, a: 2 })],
    ['Saletta', at(300, 300, { sh: 'L', k: 4, a: 3 })],
    ['Quadrata', at(1900, 900, { sh: 'L', k: 4, a: 3 })],
    ['Quadrata', at(1800, 800, { sh: 'L', k: 6, a: 3, rot: 1 })],
  ];
  const failures = [];
  for (const options of [SMALL, PHONE]) {
    for (const [name, t] of cases) {
      const { page, context, errors } = await openApp(browser, { ...options, ...one([t], res) });
      const where = `${options.viewport.width} at ${t.x},${t.y} k${t.k}`;
      const check = async (what) => {
        await settled(page);
        const under = await underControls(page, t);
        if (under.length) failures.push(`${where} ${what}: ${under.join('; ')}`);
      };
      await page.getByRole('button', { name: new RegExp('^' + name) }).click();
      await settled(page);
      await tapModule(page, t);
      await check('touched');
      await button(panel(page), 'Gruppo').click();
      await check('groups');
      await button(panel(page), 'Indietro').click();
      await check('back');
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
  assert.deepEqual(failures, []);
});

/** A long table that only fits when drawn smaller, and a small one that does not. */
const LONG = at(1800, 800, { sh: 'L', k: 6, a: 3, rot: 1 });
const LITTLE = at(1550, 1100, { k: 1 });

const view = (page) => page.locator('.plan > g').getAttribute('style');
const scale = (page) => page.locator('.plan > g').evaluate((g) => g.getScreenCTM().a);
const near = (got, wanted, what) => assert.ok(Math.abs(got - wanted) < 1e-3, `${what}: ${got}, not ${wanted}`);

const matrix = (page) =>
  page.locator('.plan > g').evaluate((g) => {
    const { a, e, f } = g.getScreenCTM();
    return [a, e, f];
  });

/** A small phone on Quadrata, with Q1 long and Q2 small. */
async function quadrata(tables = [LONG, LITTLE], device = {}, options = SMALL, room = 'Quadrata') {
  const app = await openApp(browser, {
    ...options,
    device: { ...options.device, ...device },
    ...one(tables),
  });
  await app.page.getByRole('button', { name: new RegExp('^' + room) }).click();
  await settled(app.page);
  const home = { view: await view(app.page), k: await scale(app.page) };
  const touch = await fingers(app.page);
  const open = async (t) => {
    await tapModule(app.page, t);
    await panel(app.page).waitFor();
    await settled(app.page);
  };
  const close = async () => {
    await button(panel(app.page), 'Chiudi').click();
    await panel(app.page).waitFor({ state: 'detached' });
    await settled(app.page);
  };
  return { ...app, home, touch, open, close };
}

/** Two fingers that move apart, starting on the middle of the table. */
async function pinch(page, touch, t) {
  const { x, y } = await modulePoint(page, t);
  const at = (d) => [
    { x: x - d, y, id: 1 },
    { x: x + d, y, id: 2 },
  ];
  await touch.start(at(20)[0]);
  await touch.start(...at(20));
  for (const d of [50, 80, 110]) await touch.move(...at(d));
  await touch.end();
  await settled(page);
}

test('a small table touched after a long one gets the scale of before the sheet', async () => {
  const { page, context, errors, home, open } = await quadrata();
  await open(LONG);
  const small = await scale(page);
  assert.ok(small < home.k * 0.9, `the long table is drawn smaller: ${small}`);
  await button(panel(page), 'Gruppo').click();
  await settled(page);
  await button(panel(page), 'Indietro').click();
  await settled(page);
  near(await scale(page), small, 'the same sheet, the same scale');
  await open(LITTLE);
  assert.deepEqual(await touched(page), ['Q2']);
  near(await scale(page), home.k, 'the small table');
  assert.deepEqual(errors, []);
  await context.close();
});

/** How far the middle of the modules is from the middle of the space left free above the sheet. */
async function fromMiddle(page, t) {
  const sheet = await panel(page).boundingBox();
  return page.locator('.plan > g').evaluate(
    (g, [modules, side, bottom]) => {
      const middle = (at) => (Math.min(...modules.map((m) => m[at])) + Math.max(...modules.map((m) => m[at]))) / 2;
      const p = new DOMPoint(middle(0) + side / 2, middle(1) + side / 2).matrixTransform(g.getScreenCTM());
      const top = Math.max(
        ...[...document.querySelectorAll('.top-row > *, .rooms:not(.away)')].map(
          (e) => e.getBoundingClientRect().bottom,
        ),
      );
      return Math.hypot(p.x - innerWidth / 2, p.y - (top + bottom) / 2);
    },
    [shape(t).c.map(([i, j]) => [t.x + MODULE * i, t.y + MODULE * j]), MODULE, sheet.y],
  );
}

const THIRD = at(1800, 1100, { k: 1 });

test('another table touched while the sheet is up comes to the middle of the free space', async () => {
  for (const options of [SMALL, PHONE]) {
    const where = options.viewport.width;
    const { page, context, errors, home, touch, open, close } = await quadrata([LONG, LITTLE, THIRD], {}, options);
    await open(LONG);
    const stays = await view(page);
    await page.locator('.plan > g').evaluate((g) => {
      window.views = new Set([g.getAttribute('style')]);
      new MutationObserver(() => window.views.add(g.getAttribute('style'))).observe(g, { attributes: true });
    });
    await open(LITTLE);
    const off = await fromMiddle(page, LITTLE);
    assert.ok(off <= 24, `${where}: ${off} px from the middle`);
    near(await scale(page), home.k, `${where}: scale`);
    assert.deepEqual(await underControls(page, LITTLE), [], `${where}`);
    assert.notEqual(await view(page), stays);
    assert.equal(await page.evaluate(() => window.views.size), 2, `${where}: the plan moves once`);
    // A pan by hand ends with the sheet's table, not with the next one.
    await touch.drag({ x: 60, y: 180 }, { x: 80, y: 200 });
    await settled(page);
    await open(THIRD);
    assert.deepEqual(await touched(page), ['Q3']);
    const third = await fromMiddle(page, THIRD);
    assert.ok(third <= 24, `${where}: ${third} px from the middle after a pan`);
    assert.deepEqual(await underControls(page, THIRD), [], `${where}`);
    await close();
    assert.deepEqual(errors, []);
    await context.close();
  }
});

/** In the top left corner of the building the limit of the view stops the table short of the middle. */
test('another table comes as close to the middle as the limit of the view allows', async () => {
  const corner = at(75, 75, { k: 1 });
  const first = at(300, 200, { k: 1 });
  // On its side: under the tall card of a straight table an upright phone has so
  // little plan left that the limit lets even this one reach the middle.
  const sideways = { ...PHONE, viewport: { width: 740, height: 360 } };
  const { page, context, errors, touch, open } = await quadrata([first, corner], {}, sideways, 'Saletta');
  await open(first);
  const before = await fromMiddle(page, corner);
  await open(corner);
  assert.deepEqual(await touched(page), ['S1']);
  const after = await fromMiddle(page, corner);
  assert.ok(after > 24 && after < before / 2, `${before} px before, ${after} after`);
  assert.deepEqual(await underControls(page, corner), []);
  // The plan cannot be pushed any further towards the middle.
  const across = async () => (await view(page)).match(/translate\((-?[\d.]+)px/)[1];
  const stopped = await across();
  await touch.drag({ x: 100, y: 200 }, { x: 160, y: 200 });
  await settled(page);
  assert.equal(await across(), stopped);
  assert.deepEqual(errors, []);
  await context.close();
});

test('after a pinch on the touched table the scale is the one of the fingers until the sheet closes', async () => {
  const { page, context, errors, home, touch, open, close } = await quadrata();
  await open(LONG);
  const before = await scale(page);
  await pinch(page, touch, LONG);
  const chosen = await scale(page);
  assert.ok(chosen > before * 2, `pinched from ${before} to ${chosen}`);
  const moved = await view(page);
  await button(panel(page), 'Aggiungi un modulo').first().click();
  await settled(page);
  await button(panel(page), 'Gruppo').click();
  await settled(page);
  assert.equal(await view(page), moved, 'the app moves nothing');
  await close();
  near(await scale(page), chosen, 'closed');
  assert.notEqual(await view(page), home.view);
  assert.deepEqual(errors, []);
  await context.close();
});

/** Close enough to the long table to stay on screen after a pinch on it. */
const NEAR_BY = at(1650, 1100, { k: 1 });

test('a table touched after a pinch starts from the scale of the fingers', async () => {
  const { page, context, errors, touch, open, close } = await quadrata([LONG, NEAR_BY], {}, TALL);
  await open(LONG);
  const small = await scale(page);
  const { x, y } = await modulePoint(page, LONG);
  const at = (d) => [
    { x: x - d, y, id: 1 },
    { x: x + d, y, id: 2 },
  ];
  await touch.start(at(50)[0]);
  await touch.start(...at(50));
  for (const d of [56, 62, 68]) await touch.move(...at(d));
  await touch.end();
  await settled(page);
  const chosen = await scale(page);
  assert.ok(chosen > small * 1.2, `pinched from ${small} to ${chosen}`);
  await open(NEAR_BY);
  assert.deepEqual(await touched(page), ['Q2']);
  near(await scale(page), chosen, 'the neighbor');
  await close();
  near(await scale(page), chosen, 'closed');
  assert.deepEqual(errors, []);
  await context.close();
});

test('after a pan with a table open, closing keeps the place and gives back the size', async () => {
  const { page, context, errors, home, touch, open, close } = await quadrata();
  await open(LONG);
  assert.ok((await scale(page)) < home.k * 0.9, 'drawn smaller');
  const { y } = await panel(page).boundingBox();
  // Towards the building, so that the view stays inside its limit.
  await touch.drag({ x: 70, y: y - 60 }, { x: 40, y: y + 40 });
  await settled(page);
  // The middle of what was in sight above the sheet.
  const spot = [180, (12 + (await panel(page).boundingBox()).y) / 2];
  const onPlan = () =>
    page.locator('.plan > g').evaluate((g, [px, py]) => {
      const { x, y } = new DOMPoint(px, py).matrixTransform(g.getScreenCTM().inverse());
      return [x, y];
    }, spot);
  const seen = await onPlan();
  await close();
  near(await scale(page), home.k, 'the size');
  (await onPlan()).forEach((v, i) => assert.ok(Math.abs(v - seen[i]) < 2, `the place: ${v}, not ${seen[i]}`));
  assert.deepEqual(errors, []);
  await context.close();
});

test('a table grabbed while the view glides stays under the finger', async () => {
  const { page, context, errors, touch, open } = await quadrata([THIRD, LITTLE], {}, PHONE);
  // The second table touched comes to the middle, with a glide to catch.
  await open(LITTLE);
  await page.locator('.plan > g').evaluate((g) => {
    g.addEventListener('transitionrun', () => {
      for (const a of g.getAnimations()) {
        a.pause();
        a.currentTime = 60;
      }
      window.gliding = true;
    });
  });
  await touch.tap(await modulePoint(page, THIRD));
  await page.waitForFunction(() => window.gliding);
  const from = await modulePoint(page, THIRD);
  const on = await page.evaluate(
    (p) => document.elementFromPoint(p.x, p.y).closest('[data-table]')?.dataset.index,
    from,
  );
  assert.equal(on, '0', 'the finger is on the table');
  /** From the corner of the table to the point of the plan under p, in cm. */
  const grip = async (p) => {
    const t = await first(page);
    const [a, e, f] = await matrix(page);
    return [(p.x - e) / a - t.x, (p.y - f) / a - t.y];
  };
  const held = await grip(from);
  await touch.start(from);
  const to = { x: from.x + 10, y: from.y + 30 };
  await touch.move({ x: from.x + 5, y: from.y + 15 });
  await touch.move(to);
  await frame(page);
  await frame(page);
  (await grip(to)).forEach((v, i) => assert.ok(Math.abs(v - held[i]) < 6, `${v} cm from the finger, not ${held[i]}`));
  await touch.end();
  assert.deepEqual(errors, []);
  await context.close();
});

test('opened with Enter the plan moves once', async () => {
  const { page, context, errors } = await quadrata([LONG]);
  await page.locator('.plan > g').evaluate((g) => {
    window.views = new Set([g.getAttribute('style')]);
    new MutationObserver(() => window.views.add(g.getAttribute('style'))).observe(g, { attributes: true });
  });
  await table(page, 'Q1').focus();
  await page.keyboard.press('Enter');
  await panel(page).waitFor();
  await settled(page);
  await settled(page);
  assert.equal(await page.evaluate(() => window.views.size), 2);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a phone turned and turned back shows the open table again, also after a pinch', async () => {
  const { page, context, errors, touch, open } = await quadrata([LONG], {}, PHONE);
  await open(LONG);
  await pinch(page, touch, LONG);
  for (const viewport of [{ width: 892, height: 412 }, PHONE.viewport]) {
    await page.setViewportSize(viewport);
    await frame(page);
    await settled(page);
  }
  assert.deepEqual(await underControls(page, LONG), []);
  assert.deepEqual(errors, []);
  await context.close();
});

test('on a tablet a change that keeps the table where it is does not move a panned view', async () => {
  const { page, context, errors } = await openApp(browser, {
    ...TABLET,
    ...one([at(1600, 800, { sh: 'L', k: 4, a: 2 })]),
  });
  await tapModule(page, at(1600, 800, { sh: 'L', k: 4, a: 2 }));
  await panel(page).waitFor();
  await settled(page);
  const touch = await fingers(page);
  await touch.drag({ x: 500, y: 600 }, { x: 20, y: 600 });
  await touch.drag({ x: 500, y: 600 }, { x: 20, y: 600 });
  await settled(page);
  const moved = await view(page);
  await panel(page).getByRole('switch', { name: 'Sedie anche sul lato interno' }).click();
  await settled(page);
  assert.equal(await view(page), moved);
  await button(panel(page), 'Chiudi').click();
  await settled(page);
  assert.equal(await view(page), moved, 'closed');
  assert.deepEqual(errors, []);
  await context.close();
});

test('dragging the table and the arrow keys keep the scale', async () => {
  const { page, context, errors, touch, open } = await quadrata();
  await open(LONG);
  const k = await scale(page);
  const from = await modulePoint(page, LONG);
  await touch.drag(from, { x: from.x, y: from.y + 20 });
  await settled(page);
  assert.notEqual((await first(page)).y, LONG.y, 'the table moved');
  near(await scale(page), k, 'after the drag');
  await page.locator('[data-table="Q1"]').focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowDown');
  await settled(page);
  near(await scale(page), k, 'after the arrows');
  assert.deepEqual(await underControls(page, await first(page)), [], 'and it has slid into sight');
  // The same with a scale chosen by hand, at which the table cannot be whole.
  await pinch(page, touch, await first(page));
  const chosen = await scale(page);
  await page.locator('[data-table="Q1"]').focus();
  await page.keyboard.press('ArrowDown');
  await settled(page);
  near(await scale(page), chosen, 'an arrow after a pinch');
  const again = await modulePoint(page, await first(page));
  await touch.drag(again, { x: again.x, y: again.y + 20 });
  await settled(page);
  near(await scale(page), chosen, 'a drag after a pinch');
  assert.deepEqual(errors, []);
  await context.close();
});

test('after a pan by hand a drag of the table moves no view', async () => {
  const { page, context, errors, touch, open } = await quadrata([LITTLE], {}, TALL_SMALL);
  await open(LITTLE);
  await touch.drag({ x: 60, y: 250 }, { x: 90, y: 270 });
  await settled(page);
  const moved = await view(page);
  const from = await middle(table(page, 'Q1'));
  await touch.drag(from, { x: from.x, y: 690 });
  await settled(page);
  assert.equal(await view(page), moved);
  assert.deepEqual(errors, []);
  await context.close();
});

test('closing the sheet in any way brings back the view of before', async () => {
  const { page, context, errors, home, touch, open } = await quadrata([LONG]);
  const ways = {
    X: () => button(panel(page), 'Chiudi').click(),
    back: () => page.evaluate(() => window.appBack()),
    // Above the sheet, which is tall for this table.
    'empty spot': async () => touch.tap({ x: 20, y: (await panel(page).boundingBox()).y - 15 }),
    delete: () => button(panel(page), 'Elimina').click(),
  };
  for (const [way, shut] of Object.entries(ways)) {
    await open(LONG);
    assert.notEqual(await view(page), home.view, way);
    await shut();
    await panel(page).waitFor({ state: 'detached' });
    await settled(page);
    assert.equal(await view(page), home.view, way);
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('the view glides back, a touch ends the glide, and with reduced motion there is none', async () => {
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const { page, context, errors, home, touch, open } = await quadrata([LONG], { reducedMotion });
    await open(LONG);
    // Holds every glide of the view where it starts, so that the touch finds it running.
    await page.locator('.plan > g').evaluate((g) => {
      window.glides = [];
      g.addEventListener('transitionrun', () => {
        for (const a of g.getAnimations()) {
          a.pause();
          window.glides.push([a.effect.getTiming().duration, a.effect.getTiming().easing]);
        }
      });
    });
    await button(panel(page), 'Chiudi').click();
    await panel(page).waitFor({ state: 'detached' });
    await frame(page);
    assert.equal(await view(page), home.view);
    if (reducedMotion === 'reduce') {
      assert.deepEqual(await page.evaluate(() => window.glides), []);
      near(await scale(page), home.k, 'at once');
    } else {
      await page.waitForFunction(() => window.glides.length > 0);
      assert.deepEqual(await page.evaluate(() => window.glides[0]), [200, 'ease-out']);
      await page.locator('.plan > g').evaluate((g) => g.getAnimations().forEach((a) => (a.currentTime = 100)));
      const halfway = await matrix(page);
      assert.ok(Math.abs(halfway[0] - home.k) > 0.01, 'still gliding');
      await touch.start({ x: 30, y: 200 });
      await frame(page);
      (await matrix(page)).forEach((v, i) => near(v, halfway[i], 'stopped under the finger'));
      await touch.end();
      // A finger that did nothing lets the view go on.
      await frame(page);
      assert.equal(await view(page), home.view);
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('the room buttons hide only while the sheet leaves no room for the table', async () => {
  const t = at(1700, 900, { sh: 'U', k: 3, a: 2 });
  const { page, context, errors } = await openApp(browser, { ...SMALL, ...one([t]) });
  const gone = () => page.getByRole('button', { name: 'Tutte', exact: true }).waitFor({ state: 'hidden' });
  await tapModule(page, t);
  await gone();
  await button(panel(page), 'Chiudi').click();
  await button(page, 'Tutte').waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('the drawing and the switches name the same ends of an L with an arm one short', async () => {
  const cases = [];
  for (const k of [3, 4, 5, 6, 7]) for (const rot of [0, 1, 2, 3]) cases.push({ k, rot });
  const { page, context, errors } = await openApp(browser, {
    ...TABLET,
    ...one(cases.slice(0, 1).map(() => at(1600, 800, { sh: 'L', k: 3, a: 2 }))),
  });
  await tap(page, table(page, 'Q1'));
  const sheet = panel(page);
  const names = (role) =>
    sheet
      .getByRole(role, { name: /^Capotavola/ })
      .evaluateAll((all) => all.map((e) => e.getAttribute('aria-label') ?? e.textContent));
  const same = async (what) => {
    await settled(page);
    assert.deepEqual(await names('button'), await names('switch'), what);
  };
  for (const [i] of [0, 1, 2, 3, 4].entries()) {
    for (const rot of [0, 1, 2, 3]) {
      await same(`k ${3 + i}, rot ${rot}`);
      await button(sheet, 'Ruota').click();
    }
    await button(sheet, 'Aggiungi un modulo').first().click();
    await button(sheet.getByRole('group', { name: 'Braccio' }), 'Aggiungi un modulo').click();
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('after Elimina with the keys the focus is on the drawing, not on another table', async () => {
  const { page, context, errors } = await openApp(browser, one([at(1600, 800), at(1600, 1200)]));
  await table(page, 'Q1').focus();
  await page.keyboard.press('Enter');
  await panel(page).waitFor();
  await button(panel(page), 'Elimina').focus();
  await page.keyboard.press('Enter');
  await panel(page).waitFor({ state: 'detached' });
  await frame(page);
  assert.equal(
    await page.evaluate(() => document.activeElement.getAttribute('aria-label')),
    'Pianta delle tre sale con i tavoli',
  );
  assert.deepEqual(errors, []);
  await context.close();
});

test('the list of groups stays open when another device changes the table', async () => {
  // The hot reload hook gives the page its data again, as new objects.
  const hot = () => {
    window.claude = { hot: { ready: (start) => (window.start = start)(JSON.parse(localStorage.getItem('test'))) } };
  };
  const given = { tables: [at(1600, 800, { id: 'a' })], res: [] };
  const context = await browser.newContext({ ...PHONE.device, viewport: PHONE.viewport });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((s) => localStorage.setItem('test', s), JSON.stringify(given));
  await page.addInitScript(hot);
  await page.goto('file://' + APP);
  await table(page, 'Q1').waitFor();
  await tap(page, table(page, 'Q1'));
  await button(panel(page), 'Gruppo').click();
  await page.evaluate(() => {
    const now = JSON.parse(localStorage.getItem('simSale2'));
    now.tables[0].lock = 1;
    window.start(now);
  });
  await settled(page);
  assert.equal(await button(panel(page), 'Indietro').count(), 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the tap that opens the sheet presses nothing that appears under the finger', async () => {
  const { page, context, errors } = await openApp(browser, { ...SMALL, ...one([at(1700, 1100, { k: 3 })]) });
  await page.evaluate(() => {
    window.pressed = 0;
    addEventListener('click', (e) => e.target.closest('[role=dialog]') && window.pressed++, true);
  });
  await tap(page, table(page, 'Q1'));
  assert.equal(await panel(page).count(), 1);
  assert.equal(await page.evaluate(() => window.pressed), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

/** Holds the next glide of the view ms in, as a finger that comes then finds it. */
const holdGlides = (page, ms = 60) =>
  page.locator('.plan > g').evaluate((g, ms) => {
    window.gliding = false;
    g.addEventListener('transitionrun', () => {
      if (window.gliding) return;
      for (const a of g.getAnimations()) {
        a.pause();
        a.currentTime = ms;
      }
      window.gliding = true;
    });
  }, ms);
const glideHeld = (page) => page.waitForFunction(() => window.gliding);

/** The point of the plan shown at the screen point p. */
const planAt = async (page, p) => {
  const [a, e, f] = await matrix(page);
  return [(p.x - e) / a, (p.y - f) / a];
};

const SIZES = [SMALL, PHONE, TABLET];
/** A small table in the middle of Quadrata. */
const NEAR = at(1850, 1050, { k: 1 });

/** The app on a phone on Quadrata, or on a tablet, with what the swipes need. */
async function gliding(options, tables = [NEAR]) {
  const app = await openApp(browser, { ...options, ...one(tables) });
  const { page } = app;
  const tablet = options === TABLET;
  const { width, height } = options.viewport;
  if (!tablet) await button(page, 'Tutte').waitFor();
  if (!tablet) await page.getByRole('button', { name: /^Quadrata/ }).click();
  await settled(page);
  const touch = await fingers(page);
  /** The middle of the free part of the screen, with no sheet. */
  const center = tablet ? { x: 478, y: 435 } : { x: width / 2, y: (136 + height - 152) / 2 };
  /** A spot of the drawing with nothing on it. */
  const empty = tablet ? { x: 300, y: 600 } : { x: 30, y: height - 200 };
  /** A swipe from the empty spot; the place under the middle stays where the finger left it. */
  const swipe = async (what) => {
    await glideHeld(page);
    const on = await page.evaluate((p) => {
      const e = document.elementFromPoint(p.x, p.y);
      return !!e.closest('.plan') && !e.closest('[data-table]');
    }, empty);
    assert.ok(on, `${what}: the finger is on an empty spot`);
    await touch.start(empty);
    await frame(page);
    const stopped = await scale(page);
    for (let i = 1; i <= 4; i++) await touch.move({ x: empty.x + 10 * i, y: empty.y + 5 * i });
    await frame(page);
    near(await scale(page), stopped, `${what}: nothing changes under the finger`);
    const left = await planAt(page, center);
    await touch.end();
    await settled(page);
    const now = await planAt(page, center);
    now.forEach((v, i) => assert.ok(Math.abs(v - left[i]) < 8, `${what}: the place jumps, ${v} from ${left[i]}`));
  };
  const zoom = async () => {
    if (tablet) {
      const on = await modulePoint(page, NEAR);
      await page.mouse.move(on.x, on.y);
      await page.mouse.wheel(0, -700);
    } else {
      const two = (d) => [
        { x: center.x - d, y: center.y, id: 1 },
        { x: center.x + d, y: center.y, id: 2 },
      ];
      await touch.start(two(30)[0]);
      await touch.start(...two(30));
      for (const d of [45, 60, 75]) await touch.move(...two(d));
      await touch.end();
    }
    await settled(page);
  };
  const doubleTap = async () => {
    await touch.tap(empty);
    await touch.tap(empty);
  };
  return { ...app, tablet, touch, swipe, zoom, doubleTap, empty, home: await scale(page) };
}

test('a swipe during the glide to a room ends at the scale of the room', async () => {
  for (const options of [SMALL, PHONE]) {
    const where = `${options.viewport.width}`;
    const { page, context, errors, swipe, home } = await gliding(options);
    await button(page, 'Tutte').click();
    await settled(page);
    await holdGlides(page);
    await page.getByRole('button', { name: /^Quadrata/ }).click();
    await swipe(where);
    near(await scale(page), home, where);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('a swipe during the glide of a double tap ends at the scale of the room', async () => {
  for (const options of SIZES) {
    const where = `${options.viewport.width}`;
    const { page, context, errors, swipe, zoom, doubleTap, home } = await gliding(options);
    await zoom();
    assert.ok((await scale(page)) > home * 1.5, `${where}: zoomed`);
    await holdGlides(page);
    await doubleTap();
    await swipe(where);
    near(await scale(page), home, where);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('a swipe during the glide back from a table ends at the scale of before', async () => {
  const longer = at(1800, 700, { sh: 'L', k: 9, a: 4, rot: 1 });
  for (const options of [SMALL, PHONE]) {
    const where = `${options.viewport.width}`;
    const { page, context, errors, swipe, home } = await gliding(options, [longer]);
    await tapModule(page, longer);
    assert.ok((await scale(page)) < home * 0.98, `${where}: drawn smaller`);
    await holdGlides(page);
    await button(panel(page), 'Chiudi').click();
    await swipe(where);
    near(await scale(page), home, where);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('a table dragged during a glide is dropped in sight at the right scale', async () => {
  for (const options of SIZES) {
    const where = `${options.viewport.width}`;
    const { page, context, errors, zoom, doubleTap, home } = await gliding(options);
    await zoom();
    await holdGlides(page);
    await doubleTap();
    await glideHeld(page);
    // A mouse drags a table at the first press.
    const from = await modulePoint(page, NEAR);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await frame(page);
    const stopped = await scale(page);
    assert.ok(Math.abs(stopped - home) > 0.01, `${where}: still gliding`);
    await page.mouse.move(from.x + 30, from.y + 10, { steps: 4 });
    await frame(page);
    near(await scale(page), stopped, `${where}: nothing changes under the mouse`);
    await page.mouse.up();
    await settled(page);
    near(await scale(page), home, where);
    const moved = await first(page);
    assert.notEqual(moved.x, NEAR.x, `${where}: the table moved`);
    assert.deepEqual(await underControls(page, moved), [], where);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('a drag of the table during the glide that shrinks it ends at the scale chosen for it', async () => {
  const { page, context, errors } = await gliding(TALL_SMALL, [LONG]);
  await tapModule(page, LONG);
  const small = await scale(page);
  await button(panel(page), 'Chiudi').click();
  await panel(page).waitFor({ state: 'detached' });
  await settled(page);
  await holdGlides(page, 120);
  const touch = await fingers(page);
  await touch.tap(await modulePoint(page, LONG));
  await glideHeld(page);
  // A module of the table that the sheet does not cover yet.
  const from = await page.locator('.plan > g').evaluate(
    (g, modules) =>
      modules
        .map(([x, y]) => new DOMPoint(x, y).matrixTransform(g.getScreenCTM()))
        .map(({ x, y }) => ({ x, y }))
        .find((p) => document.elementFromPoint(p.x, p.y)?.closest('[data-table]')),
    shape(LONG).c.map(([i, j]) => [LONG.x + MODULE * (i + 0.5), LONG.y + MODULE * (j + 0.5)]),
  );
  assert.ok(from, 'a module in sight during the glide');
  await touch.drag(from, { x: from.x + 10, y: from.y + 20 });
  await settled(page);
  near(await scale(page), small, 'after the drop');
  assert.notEqual((await first(page)).y, LONG.y, 'the table moved');
  assert.deepEqual(errors, []);
  await context.close();
});
