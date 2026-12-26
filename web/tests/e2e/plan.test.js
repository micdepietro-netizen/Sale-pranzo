// Pianta: the drawing, the rooms and the labels.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { APP, fingers, launch, openApp } = browserHelpers;

const PHONE = { viewport: { width: 412, height: 892 }, device: { hasTouch: true, isMobile: true } };
const TABLET = { viewport: { width: 1280, height: 800 }, device: { hasTouch: true, isMobile: true } };
// The card of a straight table holds 250 px more of switches than it used to:
// on a screen as much taller, the plan above the sheet keeps the same room.
const TALL = { viewport: { width: 412, height: 1142 }, device: { hasTouch: true, isMobile: true } };

let browser;
before(async () => {
  // The view is tested with a strip of plan over the sheet: see browser.cjs.
  browser = Object.assign(await launch(), { shortSheet: true });
});
after(async () => {
  await browser.close();
});

const plan = (page) => page.getByRole('group', { name: 'Pianta delle tre sale con i tavoli' });
const table = (page, id) => page.locator(`[data-table="${id}"]`);
/** Waits for the view to stop moving. */
const settled = (page) =>
  page.waitForFunction(() => document.getAnimations().every((a) => a.animationName === 'problem-pulse'));
const saved = (state) => ({
  init: [(s) => localStorage.setItem('simSale2', s), JSON.stringify(state)],
});

/**
 * Touches a table with the keys and, once its panel has taken the focus, goes
 * back to the table, where the keys act on it.
 */
async function choose(page, id) {
  await table(page, id).focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'Chiudi');
  await table(page, id).focus();
}

/** The table is on screen, between the given top and bottom. */
async function assertInside(page, id, top, bottom) {
  const box = await table(page, id).boundingBox();
  const { width } = page.viewportSize();
  assert.ok(box.x >= 0 && box.x + box.width <= width, `${id} across: ${box.x}..${box.x + box.width}`);
  assert.ok(box.y >= top && box.y + box.height <= bottom, `${id} down: ${box.y}..${box.y + box.height}`);
}

test('the first opening arranges the sample groups', async () => {
  const { page, context, errors } = await openApp(browser);
  assert.equal(await plan(page).count(), 1);
  assert.equal(await page.locator('[data-table]').count(), 17);
  assert.equal(await page.locator('[data-zone]').count(), 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('with saved data nothing is arranged', async () => {
  const { page, context, errors } = await openApp(browser, saved({ tables: [], res: [{ id: 1, n: 'Rossi', p: 4 }] }));
  assert.equal(await page.locator('[data-table]').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('on a phone Quadrata is whole between the bars', async () => {
  const { page, context, errors } = await openApp(browser, PHONE);
  for (let i = 1; i <= 7; i++) await assertInside(page, 'Q' + i, 136, 892 - 152);
  assert.ok(await table(page, 'Q2').getByText('Gruppo').isVisible());
  assert.deepEqual(errors, []);
  await context.close();
});

test('the room buttons show the seats and move the view', async () => {
  const { page, context, errors } = await openApp(browser, PHONE);
  const room = (name) => page.getByRole('button', { name, exact: true });
  for (const name of ['Tutte', 'Saletta 6', 'Rettangolare 46', 'Quadrata 75']) {
    const box = await room(name).boundingBox();
    assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= 412, name);
  }
  assert.equal(await room('Quadrata 75').getAttribute('aria-pressed'), 'true');
  await room('Saletta 6').click();
  await settled(page);
  assert.equal(await room('Saletta 6').getAttribute('aria-pressed'), 'true');
  await assertInside(page, 'S1', 136, 892 - 152);
  await room('Tutte').click();
  await settled(page);
  for (const id of ['S1', 'R1', 'Q7']) await assertInside(page, id, 136, 892 - 152);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the room buttons all fit on a narrow phone', async () => {
  const { page, context } = await openApp(browser, { viewport: { width: 360, height: 740 } });
  const strip = page.getByRole('group', { name: 'Sale', exact: true });
  assert.ok(await strip.evaluate((e) => e.scrollWidth <= e.clientWidth));
  await context.close();
});

test('on a tablet every table is on screen, with the legend', async () => {
  const { page, context, errors } = await openApp(browser, TABLET);
  const ids = await page.locator('[data-table]').evaluateAll((all) => all.map((e) => e.dataset.table));
  assert.equal(ids.length, 17);
  for (const id of ids) await assertInside(page, id, 0, 800);
  for (const text of ['127 coperti', '17 tavoli, 51 moduli']) assert.ok(await page.getByText(text).isVisible(), text);
  const legend = page.getByRole('list', { name: 'Posti per sala' });
  assert.deepEqual(await legend.getByRole('listitem').allTextContents(), ['Saletta6', 'Rettangolare46', 'Quadrata75']);
  assert.equal(await page.getByRole('button', { name: 'Tutte' }).count(), 0);
  // The legend covers no table and stays above the bar.
  const box = await legend.boundingBox();
  const bar = await page.getByRole('tablist').boundingBox();
  assert.ok(box.y + box.height <= bar.y);
  assert.deepEqual(errors, []);
  await context.close();
});

test('names are shown as written, closed doors leave no text in the plan', async () => {
  const state = {
    tables: [{ x: 1600, y: 800, k: 4, h: [1, 1], p: 1, lock: true }],
    res: [{ id: 1, n: '<b>&"Rossi"', t: '20:30', p: 6, d: 120, r: '' }],
  };
  const { page, context, errors } = await openApp(browser, saved(state));
  assert.ok(await table(page, 'Q1').getByText('<b>&"Rossi"').isVisible());
  assert.ok(await table(page, 'Q1').getByText('6/10').isVisible());
  assert.equal(await plan(page).locator('b').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

/** Font size in screen pixels. */
const fontSize = (locator) => locator.evaluate((e) => parseFloat(getComputedStyle(e).fontSize) * e.getScreenCTM().a);

test('labels keep their size on screen when the rooms have more pixels', async () => {
  for (const [options, name, group] of [
    [{ viewport: { width: 412, height: 892 } }, 12.5, 10.5],
    // The widest window of the phone view.
    [{ viewport: { width: 899, height: 1400 } }, 12.5, 10.5],
  ]) {
    const { page, context } = await openApp(browser, options);
    const texts = table(page, 'Q1').locator('text');
    assert.ok(Math.abs((await fontSize(texts.nth(0))) - name) < 0.6, `name ${await fontSize(texts.nth(0))}`);
    assert.ok(Math.abs((await fontSize(texts.nth(1))) - group) < 0.6, `group ${await fontSize(texts.nth(1))}`);
    await context.close();
  }
});

test('a one module table shows its name and people, a long group name is shortened', async () => {
  const state = {
    tables: [
      { x: 1600, y: 800, k: 1, h: [1, 1], p: 1 },
      { x: 1600, y: 1100, k: 2, h: [1, 1], p: 2 },
    ],
    res: [
      { id: 1, n: 'Verdi', t: '20:30', p: 4, d: 120, r: '' },
      { id: 2, n: 'Compagnia teatrale di Sant’Ambrogio', t: '20:30', p: 6, d: 120, r: '' },
    ],
  };
  const { page, context, errors } = await openApp(browser, saved(state));
  assert.equal(await table(page, 'Q1').textContent(), 'Q14');
  assert.match(await table(page, 'Q2').textContent(), /Compag[^…]*…/);
  assert.deepEqual(errors, []);
  await context.close();
});

const one = (tables, res) =>
  saved({ tables, res: res.map((r, i) => ({ id: i + 1, t: '20:30', d: 120, r: '', ...r })) });
const at = (x, y, o) => ({ x, y, k: 2, h: [1, 1], p: null, ...o });

/** Texts and lock of each table that leave its top, or cross each other. */
const spills = (page) =>
  page.locator('[data-table]').evaluateAll((all) =>
    all.flatMap((table) => {
      // Only a table of one module has no joints.
      const single = !table.querySelector('.joints').getAttribute('d');
      const top = table.querySelector('.top').getBoundingClientRect();
      const parts = [...table.querySelectorAll('text, .lock')]
        .filter((e) => parseFloat(getComputedStyle(e).fontSize) > 0)
        .map((e) => [e.textContent, e.getBoundingClientRect(), e.matches('.lock')]);
      const out = parts
        .filter(
          ([, b]) =>
            b.left < top.left - 1 || b.right > top.right + 1 || b.top < top.top - 1 || b.bottom > top.bottom + 1,
        )
        .map(([name]) => `${table.dataset.table}: ${name} leaves the table`);
      for (const [, l, isLock] of parts) {
        if (!isLock) continue;
        for (const [name, b, lock] of parts) {
          // On one module the lock sits above the name, and the box of a text
          // has room above the letters, for accents.
          const top = b.top + (single ? 0.2 * b.height : 0);
          if (!lock && b.left < l.right && l.left < b.right && top < l.bottom && l.top < b.bottom) {
            out.push(`${table.dataset.table}: the lock covers ${name}`);
          }
        }
      }
      return out;
    }),
  );

test('long names in capitals and locks stay inside their tables', async () => {
  const state = one(
    [
      at(1600, 750, { k: 3, p: 1 }),
      at(2000, 750, { p: 2 }),
      at(1600, 1000, { p: 3, lock: true }),
      at(2000, 950, { p: 3, rot: 1, lock: true }),
      at(1600, 1200, { lock: true }),
      at(1850, 1200, { k: 1, lock: true }),
      at(2150, 1200, { p: 1, rot: 1 }),
    ],
    [
      { n: 'COMPAGNIA GAMMA', p: 8 },
      { n: 'MAMMA MIA!', p: 6 },
      { n: 'W'.repeat(40), p: 6 },
    ],
  );
  for (const viewport of [PHONE.viewport, { width: 1280, height: 800 }]) {
    const { page, context, errors } = await openApp(browser, { ...state, viewport });
    await page.evaluate(() => document.fonts.ready);
    assert.deepEqual(await spills(page), []);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

/** WCAG contrast of the name of a table on its inside, with the two colors. */
test('one module tables: reserved, free, fixed and with spare seats', async () => {
  const state = one(
    [
      at(1600, 900, { k: 1, p: 1 }),
      at(1800, 900, { k: 1 }),
      at(2000, 900, { k: 1, p: 2, lock: true }),
      at(2200, 900, { k: 1, p: 3 }),
    ],
    [
      { n: 'Verdi', p: 4 },
      { n: 'Neri', p: 4 },
      { n: 'Gialli', p: 3 },
    ],
  );
  const small = { ...PHONE, viewport: { width: 360, height: 740 } };
  for (const options of [PHONE, small, TABLET]) {
    const { page, context, errors } = await openApp(browser, { ...options, ...state });
    await page.evaluate(() => document.fonts.ready);
    const texts = ['Q14', 'Q24', 'Q34fisso', 'Q43/4'];
    for (const [i, text] of texts.entries()) assert.equal(await table(page, 'Q' + (i + 1)).textContent(), text);
    // The fixture stands them close, and near a wall: the name goes on with that.
    assert.match(await table(page, 'Q4').getAttribute('aria-label'), /^Q4, Gialli, 3 persone, 4 posti(, problema: |$)/);
    assert.match(await table(page, 'Q2').getAttribute('aria-label'), /^Q2, 4 posti(, problema: |$)/);
    for (let i = 1; i <= 4; i++) {
      const lines = table(page, 'Q' + i).locator('text');
      assert.ok((await fontSize(lines.nth(1))) >= 9, `Q${i}: ${await fontSize(lines.nth(1))}`);
      const [name, people] = await Promise.all([lines.nth(0).boundingBox(), lines.nth(1).boundingBox()]);
      assert.ok(name.y + name.height / 2 < people.y, `Q${i}: the people are under the name`);
      assert.ok(Math.abs(name.x + name.width / 2 - (people.x + people.width / 2)) < 1, `Q${i}: centered`);
    }
    assert.deepEqual(await spills(page), []);
    // Seen all together on a phone, the number would be too small to read.
    if (options !== TABLET) {
      await page.getByRole('button', { name: 'Tutte', exact: true }).click();
      await settled(page);
      assert.equal(await fontSize(table(page, 'Q1').locator('text').nth(1)), 0);
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

const colors = (page, id) =>
  table(page, id).evaluate((e) => {
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const read = (color) => {
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
      return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const light = (rgb) => {
      const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const top = getComputedStyle(e.querySelector('.top'));
    const fill = read(top.fill);
    const text = [...e.querySelectorAll('text')].map((t) => {
      const [a, b] = [light(read(getComputedStyle(t).fill)), light(fill)].sort((x, y) => y - x);
      return (a + 0.05) / (b + 0.05);
    });
    return { fill: top.fill, stroke: top.stroke, contrast: Math.min(...text) };
  });

test('a free table looks different from a reserved one, in both themes', async () => {
  const state = one(
    [at(1600, 800, { p: 1 }), at(2000, 800), at(400, 200), at(1400, 200), at(100, 1200)],
    [{ n: 'Rossi', p: 6 }],
  );
  for (const colorScheme of ['light', 'dark']) {
    const { page, context } = await openApp(browser, { ...state, device: { colorScheme } });
    const reserved = await colors(page, 'Q1');
    const free = await colors(page, 'Q2');
    assert.notEqual(free.fill, reserved.fill);
    assert.notEqual(free.stroke, 'none');
    // Also a table of each other room, and one outside every room.
    for (const id of ['Q1', 'Q2', 'S1', 'R1', '?']) {
      const { contrast } = await colors(page, id);
      assert.ok(contrast >= 4.5, `${colorScheme} ${id}: ${contrast}`);
    }
    await context.close();
  }
});

test('the group line is left out rather than drawn under 9 px', async () => {
  const { page, context } = await openApp(browser, PHONE);
  const group = table(page, 'Q2').locator('text.group');
  assert.ok((await fontSize(group)) >= 9);
  await page.getByRole('button', { name: 'Tutte' }).click();
  await settled(page);
  assert.equal(await fontSize(group), 0);
  await context.close();
});

test('the room names follow the text size up to where they fill the strip', async () => {
  const { page, context } = await openApp(browser, PHONE);
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  const button = page.getByRole('button', { name: 'Tutte' });
  // 3.75% of the 412 of the screen, where the four rooms fill the strip.
  assert.equal(await button.evaluate((e) => getComputedStyle(e).fontSize), '15.45px');
  const strip = page.getByRole('group', { name: 'Sale', exact: true });
  assert.ok(await strip.evaluate((e) => e.scrollWidth <= e.clientWidth && getComputedStyle(e).overflowX === 'auto'));
  await context.close();
});

test('on a phone the walls start 12 px under the room strip', async () => {
  const { page, context } = await openApp(browser, PHONE);
  const strip = await page.getByRole('group', { name: 'Sale', exact: true }).boundingBox();
  const walls = await plan(page).locator('.walls').first().boundingBox();
  assert.ok(Math.abs(walls.y - (strip.y + strip.height) - 16) <= 1, `${walls.y} after ${strip.y + strip.height}`);
  await context.close();
});

test('a phone held sideways still shows the chosen room', async () => {
  for (const viewport of [
    { width: 892, height: 412 },
    { width: 740, height: 320 },
  ]) {
    const { page, context, errors } = await openApp(browser, { ...PHONE, viewport });
    await assertInside(page, 'Q1', 0, viewport.height);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

// Moving things on the plan.

const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
const tables = async (page) => (await state(page)).tables;
const button = (page, name) => page.getByRole('button', { name, exact: true });

/** Screen point of a point of the plan, in centimeters. */
const screenOf = (page, x, y) =>
  plan(page)
    .locator(':scope > g')
    .evaluate(
      (g, [x, y]) => {
        const p = new DOMPoint(x, y).matrixTransform(g.getScreenCTM());
        return { x: p.x, y: p.y };
      },
      [x, y],
    );
/** Screen pixels per centimeter. */
const scale = (page) =>
  plan(page)
    .locator(':scope > g')
    .evaluate((g) => g.getScreenCTM().a);
const center = async (page, id) => {
  const box = await table(page, id).locator('.top').boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const touched = (page) =>
  page.locator('[data-table][aria-pressed="true"]').evaluateAll((all) => all.map((e) => e.dataset.table));
/** Two tables far from each other, the first at x 1600, y 800. */
const TWO = [at(1600, 800), at(1600, 1200)];
const two = (options) => openApp(browser, { ...one(TWO, []), ...options });

const offset = (p, x, y) => ({ x: p.x + x, y: p.y + y });
/** Waits for the frame and the render after a gesture. */
const frame = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 1))));

async function mouseDrag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
}

test('drag with the mouse snaps to 5 cm; keys move, rotate, delete', async () => {
  const { page, context, errors } = await two();
  const k = await scale(page);
  const from = await center(page, 'Q1');
  await mouseDrag(page, from, offset(from, 101 * k, 99 * k));
  const [moved, other] = await tables(page);
  assert.ok(moved.x % 5 === 0 && moved.y % 5 === 0);
  assert.ok(Math.abs(moved.x - 1700) <= 5 && Math.abs(moved.y - 900) <= 5, `${moved.x},${moved.y}`);
  assert.deepEqual([other.x, other.y], [1600, 1200]);
  assert.deepEqual(await touched(page), ['Q1']);

  // The pressed table keeps the focus, so the keys work at once.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  const [keyed] = await tables(page);
  assert.deepEqual([keyed.x - moved.x, keyed.y - moved.y], [5, 25]);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('r');
  assert.equal((await tables(page))[0].rot, 1);
  await page.keyboard.press('Escape');
  assert.deepEqual(await touched(page), []);
  await page.keyboard.press('Delete');
  assert.equal((await tables(page)).length, 2, 'nothing touched: nothing deleted');

  await plan(page).focus();
  await page.keyboard.press('Delete');
  assert.equal((await tables(page)).length, 2);
  const again = await center(page, 'Q1');
  await page.mouse.click(again.x, again.y);
  await page.keyboard.press('Delete');
  assert.equal((await tables(page)).length, 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('tables are buttons: Tab reaches them, Enter and Space touch them', async () => {
  const { page, context, errors } = await openApp(browser);
  const q2 = page.getByRole('button', { name: /^Q2, Gruppo 2, 10 persone/ });
  assert.equal(await q2.getAttribute('tabindex'), '0');
  assert.equal(await q2.getAttribute('aria-pressed'), 'false');
  await q2.focus();
  await page.keyboard.press('Enter');
  assert.equal(await q2.getAttribute('aria-pressed'), 'true');
  // Drawn last, above the others; the focus goes to its panel and comes back.
  assert.equal(await page.locator('[data-table]').last().getAttribute('data-table'), 'Q2');
  await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'Chiudi');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement.getAttribute('data-table') === 'Q2');
  assert.equal(await q2.getAttribute('aria-pressed'), 'false');
  await page.keyboard.press(' ');
  assert.equal(await q2.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(errors, []);
  await context.close();
});

test('with touch a drag pans until a tap has marked the table', async () => {
  const { page, context, errors } = await two(TALL);
  const touch = await fingers(page);
  const k = await scale(page);
  let from = await center(page, 'Q1');
  const view = await screenOf(page, 0, 0);
  // Moving at once pans, and marks nothing.
  await touch.drag(from, offset(from, -60, -200));
  await frame(page);
  assert.deepEqual(await touched(page), []);
  assert.deepEqual([(await tables(page))[0].x, (await tables(page))[0].y], [1600, 800]);
  assert.ok(Math.abs((await screenOf(page, 0, 0)).x - (view.x - 60)) < 2, 'the view moved');

  await touch.tap(await center(page, 'Q1'));
  await frame(page);
  assert.deepEqual(await touched(page), ['Q1']);
  from = await center(page, 'Q1');
  await touch.drag(from, offset(from, 100 * k, 100 * k));
  await frame(page);
  const [moved] = await tables(page);
  assert.ok(Math.abs(moved.x - 1700) <= 5 && Math.abs(moved.y - 900) <= 5, `${moved.x},${moved.y}`);

  // Another table is marked when the finger is lifted, and a tap on an empty
  // spot lets go.
  const other = await center(page, 'Q2');
  await touch.start(other);
  await frame(page);
  assert.deepEqual(await touched(page), ['Q1']);
  await touch.end();
  await frame(page);
  assert.deepEqual(await touched(page), ['Q2']);
  await settled(page);
  await touch.tap(await screenOf(page, 2200, 1000));
  await frame(page);
  assert.deepEqual(await touched(page), []);
  assert.deepEqual(errors, []);
  await context.close();
});

test('one finger pans, two zoom, a double touch goes back to the room', async () => {
  const { page, context, errors } = await two(PHONE);
  const touch = await fingers(page);
  const [home, k] = [await screenOf(page, 0, 0), await scale(page)];
  const empty = await screenOf(page, 2200, 1350);
  await touch.drag(empty, offset(empty, -50, 0));
  await frame(page);
  assert.ok(Math.abs((await screenOf(page, 0, 0)).x - (home.x - 50)) < 2);
  assert.equal(await page.getByRole('button', { name: /^Quadrata/ }).getAttribute('aria-pressed'), 'true');

  const a = { x: 180, y: 500, id: 1 };
  const b = { x: 240, y: 500, id: 2 };
  await touch.start(a);
  await touch.start(a, b);
  await touch.move({ ...a, x: 150 }, { ...b, x: 270 });
  await frame(page);
  assert.ok(Math.abs((await scale(page)) / k - 2) < 0.05, `${(await scale(page)) / k}`);
  await touch.end();
  assert.deepEqual(
    (await tables(page)).map((t) => [t.x, t.y]),
    TWO.map((t) => [t.x, t.y]),
  );

  const spot = { x: 200, y: 620 };
  await touch.tap(spot);
  await touch.tap(spot);
  await settled(page);
  assert.ok(Math.abs((await scale(page)) - k) < 0.001);
  assert.ok(Math.abs((await screenOf(page, 0, 0)).x - home.x) < 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('choosing a room eases the view, the wheel zooms and the mouse pans', async () => {
  const { page, context, errors } = await two();
  const k = await scale(page);
  await page.mouse.move(600, 500);
  await page.mouse.wheel(0, -300);
  await frame(page);
  assert.ok((await scale(page)) > k * 1.2);
  const view = await screenOf(page, 0, 0);
  const empty = await screenOf(page, 1700, 1100);
  await mouseDrag(page, empty, offset(empty, -40, -30));
  await frame(page);
  const after = await screenOf(page, 0, 0);
  assert.ok(Math.abs(after.x - view.x + 40) < 2 && Math.abs(after.y - view.y + 30) < 2);
  await context.close();

  const phone = await openApp(browser, PHONE);
  const duration = () =>
    plan(phone.page)
      .locator(':scope > g')
      .evaluate((g) => getComputedStyle(g).transitionDuration);
  assert.equal(await duration(), '0.2s');
  await phone.context.close();
  const calm = await openApp(browser, { ...PHONE, device: { ...PHONE.device, reducedMotion: 'reduce' } });
  assert.equal(
    await plan(calm.page)
      .locator(':scope > g')
      .evaluate((g) => getComputedStyle(g).transitionProperty),
    'none',
  );
  await calm.context.close();
  assert.deepEqual(errors, []);
});

test('a second finger ends the drag where it is, and so does a cancel', async () => {
  const { page, context, errors } = await two(PHONE);
  const touch = await fingers(page);
  const k = await scale(page);
  let from = await center(page, 'Q1');
  await touch.doubleTap(from);
  // The view moves the table above the sheet, which is tall.
  await page.waitForTimeout(100);
  await settled(page);
  from = await center(page, 'Q1');
  await touch.start({ ...from, id: 1 });
  await touch.move({ ...offset(from, 100 * k, 0), id: 1 });
  await frame(page);
  // The sheet goes down, leaving the room for the second finger.
  await settled(page);
  await touch.start({ ...offset(from, 100 * k, 0), id: 1 }, { x: 200, y: 640, id: 2 });
  await touch.move({ ...offset(from, 100 * k, 40), id: 1 }, { x: 200, y: 700, id: 2 });
  await touch.end();
  await frame(page);
  assert.ok(Math.abs((await tables(page))[0].x - 1700) <= 5);
  assert.equal((await tables(page))[0].y, 800);

  // The two fingers took the mark away.
  await touch.tap(await center(page, 'Q1'));
  await settled(page);
  from = await center(page, 'Q1');
  await touch.start(from);
  await touch.move(offset(from, 0, 100 * (await scale(page))));
  await touch.cancel();
  await frame(page);
  assert.ok(Math.abs((await tables(page))[0].y - 900) <= 5);
  await button(page, 'Annulla').click();
  assert.equal((await tables(page))[0].y, 800);
  assert.deepEqual(errors, []);
  await context.close();
});

test('zone mode stays on, add mode turns off after one table', async () => {
  for (const options of [PHONE, TABLET]) {
    const { page, context, errors } = await two(options);
    const touch = await fingers(page);
    const add = button(page, 'Aggiungi tavolo');
    const zone = button(page, 'Zona libera');
    const pressed = async () => [await add.getAttribute('aria-pressed'), await zone.getAttribute('aria-pressed')];
    assert.deepEqual(await pressed(), ['false', 'false']);
    await zone.click();
    assert.deepEqual(await pressed(), ['false', 'true']);
    assert.ok(await page.getByText('Trascina sulla pianta…').isVisible());
    await add.click();
    assert.deepEqual(await pressed(), ['true', 'false']);
    assert.ok(await page.getByText('Tocca la pianta…').isVisible());

    // Outside every room nothing is added, and the mode stays on.
    await touch.tap(await screenOf(page, 1380, 900));
    await frame(page);
    assert.equal((await tables(page)).length, 2);
    assert.deepEqual(await pressed(), ['true', 'false']);
    // A finger that moves pans.
    const empty = await screenOf(page, 2000, 1450);
    await touch.drag(empty, offset(empty, -40, 0));
    await frame(page);
    assert.equal((await tables(page)).length, 2);

    await touch.tap(await screenOf(page, 2100, 1000));
    await frame(page);
    const all = await tables(page);
    assert.equal(all.length, 3);
    assert.deepEqual([all[2].x, all[2].y], [2060, 960]);
    assert.equal((await touched(page)).length, 1);
    assert.equal(await page.getByRole('dialog').count(), 1, 'the panel of the new table');
    assert.deepEqual(await pressed(), ['false', 'false']);
    assert.equal(await page.getByText('Tocca la pianta…').count(), 0);
    // The next tap on an empty spot only closes the panel.
    await button(page, 'Chiudi').click();
    await settled(page);
    await touch.tap(await screenOf(page, 2000, 1450));
    await frame(page);
    assert.equal((await tables(page)).length, 3);
    await button(page, 'Annulla').click();
    assert.equal((await tables(page)).length, 2);
    // The button also turns it off.
    await add.click();
    await add.click();
    assert.deepEqual(await pressed(), ['false', 'false']);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

/** A black message: its box, its words and how they are set. */
const message = (page, selector) =>
  page.locator(selector).evaluate((span) => {
    const words = document.createRange();
    words.selectNodeContents(span);
    const { left, right, top, bottom, width } = span.getBoundingClientRect();
    const text = words.getBoundingClientRect();
    const { textAlign, paddingLeft, paddingRight, fontSize } = getComputedStyle(span);
    const around = parseFloat(paddingLeft) + parseFloat(paddingRight);
    return { left, right, top, bottom, spare: width - text.width - around, textAlign, fontSize };
  });

test('what a tool waits for is as wide as its words and placed as the notices', async () => {
  for (const options of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, { ...options, ...saved({ tables: [], res: [] }) });
    await page.locator('.dock .split button').first().click();
    const notice = await message(page, '.notice > p span');
    const place = ({ left, right }) => (options === PHONE ? (left + right) / 2 : right);
    for (const tool of ['Aggiungi tavolo', 'Zona libera']) {
      await button(page, tool).click();
      const hint = await message(page, '.hint span');
      assert.ok(Math.abs(hint.spare) < 1, `${tool}: ${hint.spare} more than its words`);
      assert.ok(Math.abs(place(hint) - place(notice)) < 1, `${tool}: ${place(hint)}, notice ${place(notice)}`);
      assert.equal(hint.textAlign, notice.textAlign);
      assert.equal(hint.fontSize, notice.fontSize);
    }
    // Longer words take more lines, clear of the tools and of the edges.
    const short = await message(page, '.hint span');
    await page.locator('.hint span').evaluate((span) => (span.firstChild.data = `${span.textContent} `.repeat(8)));
    const long = await message(page, '.hint span');
    const tools = await page.getByRole('group', { name: 'Strumenti' }).boundingBox();
    assert.ok(long.bottom - long.top > short.bottom - short.top, 'on more lines');
    assert.ok(long.left >= 12 && long.right <= options.viewport.width - 12, `${long.left}..${long.right}`);
    assert.ok(options === PHONE ? long.bottom < tools.y : long.top > tools.y + tools.height, 'clear of the tools');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('draw a free zone, ignore a tiny one, delete a touched one', async () => {
  const { page, context, errors } = await two(PHONE);
  const touch = await fingers(page);
  const zones = () => page.locator('[data-zone]').count();
  const before = await zones();
  await button(page, 'Zona libera').click();
  await touch.drag(await screenOf(page, 2000, 1300), await screenOf(page, 2200, 1450));
  await frame(page);
  assert.equal(await zones(), before + 1);
  assert.deepEqual((await state(page)).zones.at(-1), [2000, 1300, 200, 150]);
  await touch.drag(await screenOf(page, 1600, 1350), await screenOf(page, 1630, 1450));
  await frame(page);
  assert.equal(await zones(), before + 1, 'under 40 cm');
  // A second finger zooms and draws nothing.
  const a = { ...(await screenOf(page, 1600, 1350)), id: 1 };
  await touch.start(a);
  await touch.move(offset(a, 60, 40));
  await touch.start(offset(a, 60, 40), { x: 300, y: 600, id: 2 });
  await touch.end();
  await frame(page);
  assert.equal(await zones(), before + 1);
  await settled(page);
  await touch.tap(await screenOf(page, 2100, 1375));
  await frame(page);
  assert.equal(await zones(), before);
  assert.deepEqual(errors, []);
  await context.close();
});

test('undo restores the tables, and is disabled with nothing to undo', async () => {
  for (const options of [PHONE, TABLET]) {
    const { page, context, errors } = await two(options);
    const undo = button(page, 'Annulla');
    assert.ok(await undo.isDisabled());
    // Under the card of a tablet the keys change nothing: there it is only marked.
    if (options === TABLET) {
      await table(page, 'Q1').click();
      await table(page, 'Q1').focus();
    } else await choose(page, 'Q1');
    await page.keyboard.press('Delete');
    assert.equal((await tables(page)).length, 1);
    await undo.click();
    assert.equal((await tables(page)).length, 2);
    assert.ok(await undo.isDisabled());
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('while a calculation runs the tools are off and panning still works', async () => {
  // The first opening arranges the sample groups; its first pause never ends.
  const context = await browser.newContext(PHONE.device);
  const page = await context.newPage();
  await page.setViewportSize(PHONE.viewport);
  await page.addInitScript(() => {
    const later = window.setTimeout;
    window.setTimeout = (run, ms, ...args) => (ms === 0 ? 0 : later(run, ms, ...args));
  });
  await page.goto('file://' + APP);
  await page.locator('html[data-busy]').waitFor();
  for (const name of ['Aggiungi tavolo', 'Zona libera', 'Annulla'])
    assert.ok(await button(page, name).isDisabled(), name);
  // The button at work tells how far it is: only its arrow is off.
  const halves = page.locator('.dock .split button');
  const opacity = (locator) => locator.evaluate((e) => getComputedStyle(e).opacity);
  assert.equal(await opacity(halves.first()), '1');
  assert.equal(await opacity(halves.last()), await opacity(button(page, 'Annulla')));
  const touch = await fingers(page);
  const view = await screenOf(page, 0, 0);
  await touch.drag({ x: 200, y: 600 }, { x: 140, y: 600 });
  await frame(page);
  assert.ok(Math.abs((await screenOf(page, 0, 0)).x - view.x + 60) < 2);
  await context.close();
});

test('dragging a table never redraws an unrelated one', async () => {
  const { page, context, errors } = await openApp(browser, one([at(1600, 800), at(1600, 1200), at(2000, 1200)], []));
  const from = await center(page, 'Q1');
  await page.mouse.click(from.x, from.y);
  await page.evaluate(() => {
    window.redrawn = {};
    for (const node of document.querySelectorAll('[data-table]')) {
      new MutationObserver((changes) => {
        window.redrawn[node.dataset.table] = (window.redrawn[node.dataset.table] ?? 0) + changes.length;
      }).observe(node, { subtree: true, childList: true, attributes: true, characterData: true });
    }
  });
  const k = await scale(page);
  await mouseDrag(page, from, offset(from, 100 * k, 0));
  await frame(page);
  assert.equal((await tables(page))[0].x, 1700);
  const redrawn = await page.evaluate(() => window.redrawn);
  assert.ok(!redrawn.Q2 && !redrawn.Q3, JSON.stringify(redrawn));
  assert.deepEqual(errors, []);
  await context.close();
});

test('the phone keeps 12 px under the room strip with deep safe areas', async () => {
  const { page, context } = await openApp(browser, PHONE);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 48, bottom: 34 } });
  await settled(page);
  await page.waitForFunction(() => document.querySelector('.rooms').getBoundingClientRect().top === 108);
  await frame(page);
  await settled(page);
  const strip = await page.getByRole('group', { name: 'Sale', exact: true }).boundingBox();
  const walls = await plan(page).locator('.walls').first().boundingBox();
  assert.ok(Math.abs(walls.y - (strip.y + strip.height) - 16) <= 1, `${walls.y} after ${strip.y + strip.height}`);
  await context.close();
});

test('a shorter window keeps the moved view, a turned screen starts again from it', async () => {
  const { page, context } = await two(PHONE);
  const touch = await fingers(page);
  const empty = await screenOf(page, 2200, 1350);
  const home = (await screenOf(page, 0, 0)).x;
  const chosen = await scale(page);
  await touch.drag(empty, offset(empty, -50, 0));
  await frame(page);
  // The keyboard of the phone takes height only.
  await page.setViewportSize({ width: 412, height: 560 });
  // The size is observed, then drawn.
  await frame(page);
  await frame(page);
  await settled(page);
  assert.ok(Math.abs((await screenOf(page, 0, 0)).x - home + 50) < 2);
  await page.setViewportSize({ width: 740, height: 360 });
  await frame(page);
  await settled(page);
  // The place chosen by hand stays the view to start from, at its scale.
  assert.ok(Math.abs((await scale(page)) - chosen) < 0.001);
  await context.close();
});

const places = async (page) => (await tables(page)).map((t) => [t.x, t.y, t.rot ?? 0]);

test('during a drag the editing keys and Escape do nothing', async () => {
  const { page, context, errors } = await two();
  const start = await places(page);
  const k = await scale(page);
  const from = await center(page, 'Q1');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 100 * k, from.y, { steps: 4 });
  await frame(page);
  for (const key of ['Delete', 'r', 'ArrowDown', 'Backspace', 'Escape']) await page.keyboard.press(key);
  assert.deepEqual(await touched(page), ['Q1']);
  await page.mouse.up();
  assert.deepEqual(await places(page), [[1700, 800, 0], start[1]]);
  await button(page, 'Annulla').click();
  assert.deepEqual(await places(page), start);
  assert.ok(await button(page, 'Annulla').isDisabled());
  assert.deepEqual(errors, []);
  await context.close();
});

test('editing keys act only from the touched table or the drawing', async () => {
  const { page, context, errors } = await two();
  await table(page, 'Q2').click();
  await table(page, 'Q1').focus();
  const start = await places(page);
  for (const key of ['ArrowRight', 'r', 'Delete']) await page.keyboard.press(key);
  assert.deepEqual(await places(page), start);
  await plan(page).focus();
  await page.keyboard.press('Delete');
  assert.equal((await tables(page)).length, 1);
  assert.deepEqual(errors, []);
  await context.close();
});

const style = (locator, name) => locator.evaluate((e, name) => getComputedStyle(e)[name], name);
/** Width in screen pixels of the white that shows around a touched table. */
const outlineWidth = async (page, id) => {
  const halo = parseFloat(await style(table(page, id).locator('.halo'), 'strokeWidth'));
  const top = table(page, id).locator('.top');
  const inner = (await style(top, 'stroke')) === 'none' ? 0 : parseFloat(await style(top, 'strokeWidth'));
  return ((halo - inner) / 2) * (await scale(page));
};

test('a touched free table keeps an outline in the room color inside the white one', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { page, context } = await two({ ...PHONE, device: { ...PHONE.device, colorScheme } });
    const top = table(page, 'Q1').locator('.top');
    const room = await style(table(page, 'Q1').locator('.halo, .chair').last(), 'stroke');
    const color = await style(top, 'stroke');
    await table(page, 'Q1').focus();
    await page.keyboard.press('Enter');
    assert.equal(await style(top, 'stroke'), color, `${colorScheme} ${room}`);
    assert.ok(Math.abs(parseFloat(await style(top, 'strokeWidth')) * (await scale(page)) - 4) < 0.1);
    assert.equal(await style(table(page, 'Q1').locator('.halo'), 'stroke'), 'rgb(255, 255, 255)');
    assert.ok((await outlineWidth(page, 'Q1')) >= 2.5);
    await context.close();
  }
});

test('the outline of a touched table keeps its width at every zoom', async () => {
  const { page, context } = await openApp(browser, PHONE);
  // Marked by one click: the sheet of its card would hide "Tutte".
  await table(page, 'Q2').click();
  const home = await outlineWidth(page, 'Q2');
  await button(page, 'Tutte').click();
  await settled(page);
  // The whole plan was asked for: the mark went away, a click puts it back.
  await table(page, 'Q2').click();
  for (const width of [home, await outlineWidth(page, 'Q2')]) assert.ok(width >= 2.5 && width < 3.5, String(width));
  await context.close();
});

test('a trackpad pinch zooms at a natural speed, in pixels or lines', async () => {
  const { page, context, errors } = await two();
  const zoom = async (init) => {
    const before = await scale(page);
    await plan(page).dispatchEvent('wheel', { clientX: 600, clientY: 500, ...init });
    await frame(page);
    return (await scale(page)) / before;
  };
  const pinch = await zoom({ deltaY: -10, ctrlKey: true });
  assert.ok(pinch > 1.08 && pinch < 1.13, String(pinch));
  const notch = await zoom({ deltaY: -100, ctrlKey: true });
  assert.ok(notch > 1.2 && notch < 1.35, String(notch));
  assert.ok(Math.abs((await zoom({ deltaY: 3, deltaMode: 1 })) - (await zoom({ deltaY: 48 }))) < 0.001);
  assert.deepEqual(errors, []);
  await context.close();
});

test('while a calculation runs nothing on the plan can be edited', async () => {
  // The page takes new data through the same door a live preview uses; its
  // first pause is held, so the calculation it starts never ends.
  const hot = () => {
    const later = window.setTimeout;
    window.setTimeout = (run, ms, ...args) => (window.held && ms === 0 ? 0 : later(run, ms, ...args));
    window.claude = { hot: { ready: (start) => (window.start = start)(JSON.parse(localStorage.getItem('test'))) } };
  };
  // With ids, a drag finds its table again in the data taken during it.
  const ids = TWO.map((t, i) => ({ ...t, id: 'ab'[i] }));
  const given = { tables: ids, res: [], zones: [[2000, 1300, 200, 150]] };
  const context = await browser.newContext({ ...PHONE.device, viewport: PHONE.viewport });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((s) => localStorage.setItem('test', s), JSON.stringify(given));
  await page.addInitScript(hot);
  await page.goto('file://' + APP);
  await table(page, 'Q1').waitFor();
  const touch = await fingers(page);
  const calculate = async () => {
    await page.evaluate(() => {
      const now = JSON.parse(localStorage.getItem('simSale2'));
      window.held = true;
      localStorage.removeItem('simSale2');
      // A first opening, held at its pause, then the plan as it was.
      window.start();
      window.start(now);
    });
    await page.locator('html[data-busy]').waitFor();
  };
  const again = async () => {
    await page.reload();
    await table(page, 'Q1').waitFor();
  };
  /** After one action, the plan is as it was. */
  const unchanged = async (start, what) => {
    await frame(page);
    const now = await state(page);
    assert.deepEqual({ tables: now.tables, zones: now.zones }, start, what);
  };
  const current = async () => {
    const { tables, zones } = await state(page);
    return { tables, zones };
  };
  /** The finger goes from one point to another, and the view goes with it. */
  const pans = async (from, what) => {
    const view = (await screenOf(page, 0, 0)).x;
    await touch.drag(from, offset(from, -40, 0));
    await frame(page);
    assert.ok(Math.abs((await screenOf(page, 0, 0)).x - view + 40) < 2, what);
  };

  // Each gesture starts before the calculation and ends during it, then is
  // tried again from the start.
  await button(page, 'Aggiungi tavolo').click();
  let start = await current();
  await touch.start(await screenOf(page, 2100, 1000));
  await calculate();
  await touch.end();
  await unchanged(start, 'a tap begun before adds nothing');
  assert.ok(await button(page, 'Aggiungi tavolo').isDisabled());
  await touch.tap(await screenOf(page, 2100, 1000));
  await unchanged(start, 'add');

  await again();
  await button(page, 'Zona libera').click();
  start = await current();
  await touch.start(await screenOf(page, 1600, 1350));
  await touch.move(await screenOf(page, 1800, 1500));
  await calculate();
  await touch.end();
  await unchanged(start, 'a zone begun before is not drawn');
  assert.ok(await button(page, 'Zona libera').isDisabled());
  await pans(await screenOf(page, 1800, 1500), 'an empty spot pans in zone mode');
  await unchanged(start, 'no zone drawn');
  await touch.tap(await screenOf(page, 2100, 1375));
  await unchanged(start, 'no zone erased');

  await again();
  await button(page, 'Zona libera').click();
  start = await current();
  await touch.start(await screenOf(page, 2100, 1375));
  await calculate();
  await touch.end();
  await unchanged(start, 'a tap on a zone begun before erases nothing');

  await again();
  await table(page, 'Q1').focus();
  await page.keyboard.press('Enter');
  // Something to undo.
  await page.keyboard.press('ArrowRight');
  await frame(page);
  start = await current();
  const from = await center(page, 'Q1');
  await touch.start(from);
  await calculate();
  await touch.move(offset(from, 60, 40));
  await unchanged(start, 'a drag begun before moves nothing');
  await touch.end();
  await unchanged(start, 'nor when it ends');
  assert.ok(await button(page, 'Annulla').isDisabled());
  await pans(await center(page, 'Q1'), 'a touched table pans');
  await unchanged(start, 'touch drag');
  const grip = await center(page, 'Q1');
  await mouseDrag(page, grip, offset(grip, 0, 40));
  await unchanged(start, 'mouse drag');
  for (const key of ['ArrowRight', 'r', 'Delete']) {
    await choose(page, 'Q1');
    await page.keyboard.press(key);
    await unchanged(start, key);
  }
  await button(page, 'Chiudi').click();
  await settled(page);
  const k = await scale(page);
  // Panning and zooming still work.
  const view = await screenOf(page, 0, 0);
  await touch.drag({ x: 200, y: 620 }, { x: 150, y: 620 });
  await frame(page);
  assert.ok(Math.abs((await screenOf(page, 0, 0)).x - view.x + 50) < 2);
  await touch.start({ x: 180, y: 500, id: 1 });
  await touch.start({ x: 180, y: 500, id: 1 }, { x: 240, y: 500, id: 2 });
  await touch.move({ x: 150, y: 500, id: 1 }, { x: 270, y: 500, id: 2 });
  await touch.end();
  await frame(page);
  assert.ok((await scale(page)) > k * 1.5);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a free table shows its seats without the word when it would touch the edges', async () => {
  const { page, context } = await two(PHONE);
  const word = table(page, 'Q1').locator('.unit');
  assert.equal(await fontSize(word), 0);
  const air = async () => {
    const top = await table(page, 'Q1').locator('.top').boundingBox();
    const text = await table(page, 'Q1').locator('text').first().boundingBox();
    return Math.min(text.x - top.x, top.x + top.width - (text.x + text.width));
  };
  assert.ok((await air()) >= 4, String(await air()));
  await page.mouse.move(150, 450);
  await page.mouse.wheel(0, -600);
  await frame(page);
  assert.ok((await fontSize(word)) > 9);
  assert.ok((await air()) >= 4, String(await air()));
  await context.close();
});

test('the tablet legend has a ground colored background, not glass', async () => {
  const { page, context } = await openApp(browser, TABLET);
  const legend = page.locator('.legend');
  assert.notEqual(await style(legend, 'backgroundColor'), 'rgba(0, 0, 0, 0)');
  assert.equal(await style(legend, 'backdropFilter'), 'none');
  await context.close();
});

test('the tablet legend counts tables and modules on one line', async () => {
  const one = { tables: [{ x: 1600, y: 800, k: 1, h: [1, 1], p: null }], res: [] };
  for (const [data, text] of [
    [undefined, '17 tavoli, 51 moduli'],
    [one, '1 tavolo, 1 modulo'],
  ]) {
    const init = data && [(s) => localStorage.setItem('simSale2', s), JSON.stringify(data)];
    const { page, context, errors } = await openApp(browser, { viewport: { width: 1000, height: 600 }, init });
    const line = page.locator('.legend p');
    assert.equal(await line.locator('span').textContent(), text);
    const lines = await line.locator('span, b').evaluateAll((all) =>
      all.map((e) => {
        const range = document.createRange();
        range.selectNodeContents(e);
        return (
          range.getClientRects().length && e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).fontSize)
        );
      }),
    );
    assert.ok(
      lines.every((n) => n < 2),
      `wraps: ${lines}`,
    );
    assert.equal(await line.evaluate((e) => e.scrollWidth <= e.clientWidth), true);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

const outlined = (page, locator) => locator.evaluate((e) => getComputedStyle(e).outlineStyle !== 'none');

test('the plan is outlined for the keys, never after a touch', async () => {
  for (const options of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, options);
    const svg = page.locator('svg.plan');
    const touch = await fingers(page);
    const box = await svg.boundingBox();
    // Bare floor, between the walls and the controls.
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await touch.drag(at, { x: at.x + 30, y: at.y + 30 });
    // A WebView may count the focus given by a touch as one to be shown.
    await svg.evaluate((e) => (e.blur(), e.focus({ focusVisible: true })));
    assert.equal(await outlined(page, svg), false, 'after a drag');
    await page.keyboard.press('Shift');
    assert.equal(await outlined(page, svg), true, 'with the keys');
    await touch.tap(at);
    await svg.evaluate((e) => (e.blur(), e.focus({ focusVisible: true })));
    assert.equal(await outlined(page, svg), false, 'after a tap');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('the plan of Serata is not outlined after a touch', async () => {
  const { page, context, errors } = await openApp(browser, TABLET);
  await page.getByRole('tab', { name: 'Serata', exact: true }).click();
  const svg = page.locator('[role="tabpanel"]:not([hidden]) svg.plan');
  const box = await svg.boundingBox();
  const touch = await fingers(page);
  await touch.tap({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  assert.equal(await outlined(page, svg), false);
  assert.deepEqual(errors, []);
  await context.close();
});
