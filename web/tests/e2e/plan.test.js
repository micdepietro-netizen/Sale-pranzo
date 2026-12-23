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
  for (let i = 1; i <= 7; i++) await assertInside(page, 'Q' + i, 174, 892 - 152);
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
  await assertInside(page, 'S1', 174, 892 - 152);
  await room('Tutte').click();
  for (const id of ['S1', 'R1', 'Q7']) await assertInside(page, id, 174, 892 - 152);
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
  assert.match(await table(page, 'Q2').textContent(), /Compagnia[^…]*…$/);
  assert.deepEqual(errors, []);
  await context.close();
});
