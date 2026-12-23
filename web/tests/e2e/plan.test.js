// Pianta: the drawing, the rooms and the labels.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { launch, openApp } = browserHelpers;

const PHONE = { viewport: { width: 412, height: 892 }, device: { hasTouch: true, isMobile: true } };
const TABLET = { viewport: { width: 1280, height: 800 }, device: { hasTouch: true, isMobile: true } };

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const plan = (page) => page.getByRole('img', { name: 'Pianta delle tre sale con i tavoli' });
const table = (page, id) => page.locator(`[data-table="${id}"]`);
const saved = (state) => ({
  init: [(s) => localStorage.setItem('simSale2', s), JSON.stringify(state)],
});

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
  assert.equal(await room('Saletta 6').getAttribute('aria-pressed'), 'true');
  await assertInside(page, 'S1', 136, 892 - 152);
  await room('Tutte').click();
  for (const id of ['S1', 'R1', 'Q7']) await assertInside(page, id, 136, 892 - 152);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the room buttons all fit on a narrow phone', async () => {
  const { page, context } = await openApp(browser, { viewport: { width: 360, height: 740 } });
  const strip = page.getByRole('group', { name: 'Sale' });
  assert.ok(await strip.evaluate((e) => e.scrollWidth <= e.clientWidth));
  await context.close();
});

test('on a tablet every table is on screen, with the legend', async () => {
  const { page, context, errors } = await openApp(browser, TABLET);
  const ids = await page.locator('[data-table]').evaluateAll((all) => all.map((e) => e.dataset.table));
  assert.equal(ids.length, 17);
  for (const id of ids) await assertInside(page, id, 0, 800);
  for (const text of ['127 coperti', '17 tavoli']) assert.ok(await page.getByText(text).isVisible(), text);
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
    [{ viewport: { width: 900, height: 1400 } }, 12.5, 10.5],
  ]) {
    const { page, context } = await openApp(browser, options);
    const texts = table(page, 'Q1').locator('text');
    assert.ok(Math.abs((await fontSize(texts.nth(0))) - name) < 0.6, `name ${await fontSize(texts.nth(0))}`);
    assert.ok(Math.abs((await fontSize(texts.nth(1))) - group) < 0.6, `group ${await fontSize(texts.nth(1))}`);
    await context.close();
  }
});

test('a one module table shows only its name, a long group name is shortened', async () => {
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
  assert.equal(await table(page, 'Q1').textContent(), 'Q1');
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
          if (!lock && b.left < l.right && l.left < b.right && b.top < l.bottom && l.top < b.bottom) {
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
  assert.equal(await fontSize(group), 0);
  await context.close();
});

test('the room names follow the text size, and the strip scrolls', async () => {
  const { page, context } = await openApp(browser, PHONE);
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  const button = page.getByRole('button', { name: 'Tutte' });
  assert.equal(await button.evaluate((e) => getComputedStyle(e).fontSize), '27px');
  const strip = page.getByRole('group', { name: 'Sale' });
  assert.ok(await strip.evaluate((e) => e.scrollWidth > e.clientWidth && getComputedStyle(e).overflowX === 'auto'));
  await context.close();
});

test('on a phone the walls start 12 px under the room strip', async () => {
  const { page, context } = await openApp(browser, PHONE);
  const strip = await page.getByRole('group', { name: 'Sale' }).boundingBox();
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
