// The card of a table on a tablet and on a phone: the large drawing over the
// darkened plan, the column, how a sheet opens and closes, and what fades.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import timed from './timed.cjs';

const { launch } = browserHelpers;
const { TABLET, openTimed, timedState } = timed;
// The sheets rise and fall here as they do for a person.
const PHONE = { ...timed.PHONE, device: { ...timed.PHONE.device, sheetMotion: true } };
const SMALL_TABLET = { viewport: { width: 960, height: 600 }, device: TABLET.device };

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const panel = (page) => page.getByRole('dialog');
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const table = (page, id) => page.locator(`[data-table="${id}"]`);
const box = (locator) => locator.evaluate((e) => e.getBoundingClientRect().toJSON());
/** The dot of the problems pulses without an end. */
const still = (page) =>
  page.waitForFunction(() => document.getAnimations().every((a) => a.effect.getComputedTiming().endTime === Infinity));
const rising = (page) =>
  page.evaluate(() => document.getAnimations().filter((a) => a.animationName?.startsWith('sheet-')).length);

async function open(options, id = 'R5', state) {
  const app = await openTimed(browser, { ...options, state });
  await table(app.page, id).dblclick({ force: true });
  await panel(app.page).waitFor();
  return app;
}

test('on a tablet the drawing stands on the darkened plan, and only the X, Back and Esc close', async () => {
  for (const options of [TABLET, SMALL_TABLET]) {
    const { page, context, errors } = await open(options);
    await still(page);
    const art = await box(panel(page).locator('.art'));
    const column = await box(panel(page));
    const bar = await box(page.locator('.tabbar'));
    const top = await box(page.locator('.top-row .capsule').first());
    assert.ok(art.right < column.left && art.top > top.bottom && art.bottom < bar.top, JSON.stringify(art));
    assert.ok(Math.abs((art.left + art.right) / 2 - column.left / 2) < 4);
    // The column takes the whole height, with the actions at its bottom.
    assert.ok(Math.abs(column.bottom - bar.bottom) < 2);
    const actions = await box(panel(page).locator('.actions'));
    assert.ok(column.bottom - actions.bottom < 24, JSON.stringify([column, actions]));
    // The bars stay over the film; the plan is under it.
    const onPlan = ([x, y]) => !!document.elementFromPoint(x, y).closest('svg.plan');
    assert.equal(await page.evaluate(onPlan, [20, column.top + 200]), false);
    assert.equal(await page.locator('.plan-film').count(), 1);
    await button(page, 'Annulla').waitFor();
    const state = () =>
      page.evaluate(() => [
        document.querySelector('.plan > g').getAttribute('style'),
        [...document.querySelectorAll('[data-table][aria-pressed="true"]')].map((e) => e.dataset.table),
        localStorage.getItem('simSale2'),
      ]);
    const before = await state();
    await page.mouse.click(20, column.top + 200);
    await page.mouse.dblclick(20, column.top + 200);
    await page.mouse.wheel(0, -200);
    await page.mouse.down();
    await page.mouse.move(120, column.top + 260, { steps: 6 });
    await page.mouse.up();
    assert.deepEqual(await state(), before);
    assert.equal(await panel(page).count(), 1);
    for (const close of [
      () => page.keyboard.press('Escape'),
      () => page.evaluate(() => window.appBack()),
      () => button(panel(page), 'Chiudi').click(),
    ]) {
      if (!(await panel(page).count())) await table(page, 'R5').dblclick({ force: true });
      await close();
      await panel(page).waitFor({ state: 'detached' });
      assert.equal(await page.locator('.plan-film').count(), 0);
    }
    // A tool that works on the plan closes the card.
    await table(page, 'R5').dblclick({ force: true });
    await button(page, 'Zona libera').click();
    await panel(page).waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('the large drawing follows the table, and a big one fits', async () => {
  const state = await timedState(browser);
  Object.assign(
    state.tables.find((t) => t.p === 14),
    { sh: 'U', k: 12, a: 8 },
  );
  const { page, context } = await openTimed(browser, { ...SMALL_TABLET, state });
  await table(page, 'Q1').press('Enter');
  await still(page);
  const art = await box(panel(page).locator('.art'));
  assert.ok(art.left >= 0 && art.top > 60 && art.right < (await box(panel(page))).left && art.bottom < 600 - 70);
  await panel(page).getByRole('radio', { name: 'In linea' }).click();
  const line = await box(panel(page).locator('.art'));
  assert.ok(line.width > line.height * 3, JSON.stringify(line));
  await context.close();
});

test('a late table is as red in the card as on the plan', async () => {
  for (const options of [PHONE, TABLET]) {
    const { page, context } = await open(options);
    const fill = (selector) => page.locator(selector).evaluate((e) => getComputedStyle(e).fill);
    assert.equal(await fill('.art .top'), await fill('[data-table="R5"] .top'));
    assert.match(await panel(page).locator('.badge').getAttribute('class'), /late/);
    await context.close();
  }
});

test('the dashes stop before the written length', async () => {
  const { page, context } = await open({ ...PHONE, viewport: { width: 360, height: 740 } }, 'Q1');
  await still(page);
  const hit = await panel(page)
    .locator('.art svg')
    .evaluate((svg) => {
      const text = svg.querySelector('text').getBoundingClientRect();
      const path = svg.querySelector('.joints');
      const at = path.getScreenCTM();
      const points = [];
      for (let l = 0; l < path.getTotalLength(); l++) points.push(path.getPointAtLength(l).matrixTransform(at));
      return points.filter((p) => p.x > text.left && p.x < text.right && p.y > text.top + 2 && p.y < text.bottom - 2)
        .length;
    });
  assert.equal(hit, 0);
  await context.close();
});

test('a sheet of a phone rises and falls, and not with reduced motion or on a new content', async () => {
  const { page, context } = await openTimed(browser, PHONE);
  await table(page, 'R5').dblclick({ force: true });
  assert.equal(await rising(page), 1);
  await still(page);
  // Another content of the same sheet.
  await button(panel(page), 'Gruppo').click();
  assert.equal(await rising(page), 0);
  await button(panel(page), 'Chiudi').click();
  const leaving = page.locator('.sheet-leaving');
  assert.equal(await leaving.count(), 1);
  assert.equal(await panel(page).count(), 0);
  await leaving.waitFor({ state: 'detached' });
  await context.close();

  const calm = { ...PHONE, device: { ...PHONE.device, reducedMotion: 'reduce' } };
  const quiet = await open(calm);
  assert.equal(await rising(quiet.page), 0);
  await button(panel(quiet.page), 'Chiudi').click();
  assert.equal(await quiet.page.locator('.sheet-leaving').count(), 0);
  await quiet.context.close();
});

test('a sheet that scrolls fades at its bottom while there is more, with reduced motion too', async () => {
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const { page, context } = await open({
      viewport: { width: 360, height: 740 },
      device: { ...PHONE.device, reducedMotion },
    });
    await still(page);
    const body = panel(page).locator('.panel-body');
    const mask = () => body.evaluate((e) => getComputedStyle(e).maskImage);
    assert.match(await mask(), /gradient/);
    await body.evaluate((e) => (e.scrollTop = e.scrollHeight));
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.panel-body')).maskImage === 'none');
    await context.close();
  }
});

test('minus, plus and the mirrors give 44 to the finger, in rows as high as the others', async () => {
  const { page, context } = await open(PHONE);
  await still(page);
  const reach = (locator) =>
    locator.evaluate((e) => {
      e.scrollIntoView({ block: 'center' });
      const b = e.getBoundingClientRect();
      const x = b.x + b.width / 2;
      const y = b.y + b.height / 2;
      return [y - 21.5, y + 21.5].every((at) => e.contains(document.elementFromPoint(x, at)));
    });
  for (const name of ['Aggiungi un modulo', 'Verticale', 'Orizzontale']) {
    assert.equal(await reach(button(panel(page), name).first()), true, name);
  }
  await context.close();
});

test('on a tablet Tab and the keys do not reach the plan under the card; Esc closes it', async () => {
  const state = await timedState(browser);
  state.zones = [[100, 100, 200, 200]];
  const { page, context, errors } = await open(TABLET, 'R5', state);
  const saved = () => page.evaluate(() => localStorage.getItem('simSale2'));
  const before = await saved();
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => !!document.activeElement.closest('svg.plan')), false, `Tab ${i}`);
  }
  // Even with the focus left on them, as a mouse may leave it.
  for (const target of [
    table(page, 'R5'),
    table(page, 'R1'),
    page.locator('[data-zone="0"]'),
    page.locator('svg.plan'),
  ]) {
    for (const key of ['ArrowDown', 'Shift+ArrowLeft', 'Delete', 'r', 'Enter', ' ']) {
      await target.focus();
      await page.keyboard.press(key);
    }
  }
  assert.equal(await saved(), before);
  assert.equal(await panel(page).getByRole('heading').first().textContent(), 'Colombo');
  await table(page, 'R1').focus();
  await page.keyboard.press('Escape');
  await panel(page).waitFor({ state: 'detached' });
  // And back within reach.
  assert.equal(await table(page, 'R1').getAttribute('tabindex'), '0');
  assert.equal(await page.locator('[data-zone="0"]').getAttribute('tabindex'), '0');
  assert.deepEqual(errors, []);
  await context.close();
});
