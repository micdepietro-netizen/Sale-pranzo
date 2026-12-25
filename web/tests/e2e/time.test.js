// Pianta at a chosen time: the capsule, the chart and the present minute.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import timed from './timed.cjs';

const { launch, openApp, openCard } = browserHelpers;
const { PHONE, TABLET, openTimed, timedState } = timed;

let browser;
before(async () => {
  // The view is tested with a strip of plan over the sheet: see browser.cjs.
  browser = Object.assign(await launch(), { shortSheet: true });
});
after(async () => {
  await browser.close();
});

const planOf = (page) => page.getByRole('tabpanel', { name: 'Pianta' });
const pill = (page) => planOf(page).locator('.time-pill');
const back = (page) => planOf(page).getByRole('button', { name: /^Torna ad adesso/ });
const chart = (page) => planOf(page).getByRole('slider', { name: 'Ora della serata' });
const pillSays = (page, text) =>
  page.waitForFunction(
    (t) => document.querySelector('#section-plan .time-pill').textContent === t,
    text.replace(' ', ''),
  );
const step = async (page, key, times) => {
  await chart(page).focus();
  for (let i = 0; i < times; i++) await page.keyboard.press(key);
};

test('today the capsule says the present minute, which moves by itself', async () => {
  const { page, context, errors } = await openTimed(browser);
  await pillSays(page, '21:10 adesso');
  assert.equal(await back(page).count(), 0);
  await page.clock.runFor('01:00');
  await pillSays(page, '21:11 adesso');
  // Back to the front after a long sleep.
  await page.clock.setSystemTime(new Date('2026-12-24T21:42:00+01:00'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await pillSays(page, '21:42 adesso');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a touch on the time opens the chart, and a button goes back to now', async () => {
  const { page, context, errors } = await openTimed(browser);
  await pill(page).click();
  assert.equal(await pill(page).getAttribute('aria-expanded'), 'true');
  assert.equal(await chart(page).getAttribute('aria-valuetext'), '21:10');
  const card = planOf(page).getByRole('group', { name: 'Ora mostrata' });
  assert.ok(await card.getByText(/^\d+ sedut[oi]$/).isVisible());
  // The tools give their place to the chart.
  assert.equal(await page.getByRole('group', { name: 'Strumenti' }).isVisible(), false);
  // The people of the evening are drawn, a shape for each room.
  const shapes = await card.locator('.time-area').evaluateAll((all) => all.map((e) => e.getAttribute('d')));
  assert.equal(shapes.length, 3);
  for (const d of shapes) assert.doesNotMatch(d, /NaN|undefined/);
  await step(page, 'ArrowRight', 5);
  await pillSays(page, '21:35 scelta');
  assert.equal(await card.getByRole('button', { name: 'Adesso, 21:10' }).count(), 1);
  // Over the bar, and nothing of it outside the screen.
  const [box, bar] = [await card.boundingBox(), await page.getByRole('tablist').boundingBox()];
  assert.ok(box.y + box.height <= bar.y && box.x >= 0 && box.x + box.width <= 412);
  await card.getByRole('button', { name: 'Chiudi' }).click();
  assert.equal(await chart(page).count(), 0);
  assert.equal(await pill(page).textContent(), '21:35scelta');
  // The chosen time stays when the present moves.
  await page.clock.runFor('01:00');
  await pillSays(page, '21:35 scelta');
  const box2 = await back(page).boundingBox();
  assert.ok(box2.width >= 44 && box2.height >= 44);
  assert.equal((await back(page).textContent()).trim(), '21:11');
  await back(page).click();
  await pillSays(page, '21:11 adesso');
  assert.equal(await back(page).count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Serata shows the same minute, and Android back closes the chart first', async () => {
  const { page, context, errors } = await openTimed(browser);
  await pill(page).click();
  await step(page, 'ArrowRight', 3);
  assert.ok(await page.evaluate(() => window.appBack()));
  assert.equal(await chart(page).count(), 0);
  await pillSays(page, '21:25 scelta');
  await page.getByRole('tab', { name: 'Serata' }).click();
  const serata = page.getByRole('tabpanel', { name: 'Serata' }).getByRole('slider');
  assert.equal(await serata.getAttribute('aria-valuetext'), '21:25');
  await serata.focus();
  await page.keyboard.press('ArrowRight');
  await page.getByRole('tab', { name: 'Pianta' }).click();
  await pillSays(page, '21:30 scelta');
  assert.deepEqual(errors, []);
  await context.close();
});

test('on another day there is no present: the opening time, and the date under the name', async () => {
  const state = await timedState(browser, { date: '2026-12-31' });
  state.name = 'Capodanno';
  state.tables = [];
  state.res = [];
  const { page, context, errors } = await openTimed(browser, { ...PHONE, state });
  await pillSays(page, '19:30 scelta');
  assert.equal(await back(page).count(), 0);
  assert.equal(await planOf(page).locator('.evening-state').textContent(), 'gio 31/12');
  assert.equal(await pill(page).evaluate((e) => e.classList.contains('dark')), false);
  await pill(page).click();
  await step(page, 'ArrowRight', 1);
  await pillSays(page, '19:35 scelta');
  assert.equal(
    await planOf(page)
      .getByRole('button', { name: /^Adesso/ })
      .count(),
    0,
  );
  assert.deepEqual(errors, []);
  await context.close();
});

test('an evening with nothing about the time has no time in its capsule', async () => {
  const { page, context, errors } = await openApp(browser, PHONE);
  assert.equal(await planOf(page).locator('.time-pill').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('on a tablet the chart takes the place of the legend and the options stay', async () => {
  const { page, context, errors } = await openTimed(browser, TABLET);
  await pillSays(page, '21:10 adesso');
  await pill(page).click();
  const card = planOf(page).getByRole('group', { name: 'Ora mostrata' });
  const box = await card.boundingBox();
  const bar = await page.getByRole('tablist').boundingBox();
  assert.ok(box.y + box.height <= bar.y && box.width <= 500);
  assert.equal(await planOf(page).locator('.legend').count(), 0);
  assert.ok(await page.getByRole('heading', { name: 'Come disporli' }).isVisible());
  await pill(page).click();
  assert.equal(await planOf(page).locator('.legend').count(), 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('on a narrow phone the name and the problems stay whole beside the time', async () => {
  const { page, context } = await openTimed(browser, { ...PHONE, viewport: { width: 360, height: 740 } });
  await pill(page).click();
  await step(page, 'ArrowRight', 5);
  await pill(page).click();
  const cut = await planOf(page)
    .locator('.evening-name b, .evening-state > span:last-child')
    .evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth || e.clientHeight > 24).length);
  assert.equal(cut, 0);
  const [capsule, undo] = await Promise.all(
    ['.name-capsule', '.undo'].map((s) => planOf(page).locator(s).boundingBox()),
  );
  assert.ok(capsule.x + capsule.width <= undo.x && undo.x + undo.width <= 360);
  await context.close();
});

test('the open chart follows the changes of the tables', async () => {
  const { page, context, errors } = await openTimed(browser, TABLET);
  await pill(page).click();
  const seated = planOf(page).locator('.plan-time header p span');
  const before = await seated.textContent();
  // Santoro are 14.
  await openCard(planOf(page).locator('[data-table="Q1"]'));
  await page.getByRole('button', { name: 'Elimina', exact: true }).click();
  await page.waitForFunction(
    (text) => document.querySelector('.plan-time header p span').textContent !== text,
    before,
    { timeout: 5000 },
  );
  assert.equal(parseInt(await seated.textContent(), 10), parseInt(before, 10) - 14);
  assert.deepEqual(errors, []);
  await context.close();
});
