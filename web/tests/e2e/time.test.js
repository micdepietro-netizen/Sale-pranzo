// Pianta at a chosen time: the capsule, the chart and the present minute.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import timed from './timed.cjs';

const { launch, openApp, openCard } = browserHelpers;
const { PHONE, TABLET, openTimed, timedState, chartPoint, dragTo } = timed;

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
/** No button goes back to now: nothing is left of it. */
const back = (page) => planOf(page).getByRole('button', { name: /^Torna/ });
const chart = (page) => planOf(page).getByRole('slider', { name: 'Ora della serata' });
const pillSays = (page, text) =>
  page.waitForFunction(
    (t) => document.querySelector('#section-plan .time-pill').textContent === t,
    text.replace(' ', ', '),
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

test('a touch on the time opens the chart, and the line goes back to now', async () => {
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
  assert.equal(await back(page).count(), 0);
  // Over the bar, and nothing of it outside the screen.
  const [box, bar] = [await card.boundingBox(), await page.getByRole('tablist').boundingBox()];
  assert.ok(box.y + box.height <= bar.y && box.x >= 0 && box.x + box.width <= 412);
  // A second touch on the time closes it.
  await pill(page).click();
  assert.equal(await chart(page).count(), 0);
  assert.equal(await pill(page).textContent(), '21:35, scelta');
  // The chosen time stays when the present moves.
  await page.clock.runFor('01:00');
  await pillSays(page, '21:35 scelta');
  assert.equal(await back(page).count(), 0);
  await pill(page).click();
  await dragTo(page, chart(page), 21 * 60 + 11, 5);
  await pillSays(page, '21:11 adesso');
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

test('on another day there is no present: the opening time, and nothing under the name', async () => {
  const state = await timedState(browser, { date: '2026-12-31' });
  state.name = 'Capodanno';
  state.tables = [];
  state.res = [];
  const { page, context, errors } = await openTimed(browser, { ...PHONE, state });
  await pillSays(page, '19:30 scelta');
  assert.equal(await back(page).count(), 0);
  assert.equal((await planOf(page).locator('.evening-name').textContent()).trim(), 'Capodanno');
  assert.equal(await pill(page).evaluate((e) => e.classList.contains('dark')), false);
  await pill(page).click();
  await step(page, 'ArrowRight', 1);
  await pillSays(page, '19:35 scelta');
  assert.equal(await back(page).count(), 0);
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

test('on a narrow phone the name stays whole beside a chosen time and the dot', async () => {
  const { page, context } = await openTimed(browser, { ...PHONE, viewport: { width: 360, height: 740 } });
  await pill(page).click();
  await step(page, 'ArrowRight', 5);
  await pill(page).click();
  const cut = await planOf(page)
    .locator('.evening-name b')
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
  const seated = planOf(page).locator('.plan-time .sr-only').first();
  const before = await seated.textContent();
  // Santoro are 14.
  await openCard(planOf(page).locator('[data-table="Q1"]'));
  await page.getByRole('button', { name: 'Elimina', exact: true }).click();
  await page.waitForFunction((text) => document.querySelector('.plan-time .sr-only').textContent !== text, before, {
    timeout: 5000,
  });
  assert.equal(parseInt(await seated.textContent(), 10), parseInt(before, 10) - 14);
  assert.deepEqual(errors, []);
  await context.close();
});

// Off the steps of 5 minutes: 21:12.
const AT_2112 = 21 * 60 + 12;
const NARROW = { ...PHONE, viewport: { width: 360, height: 740 } };

/** Pianta with the chart open at `clock` of the evening of 24/12. */
async function openChart(clock = '21:12', options = PHONE) {
  const opened = await openTimed(browser, { ...options, now: `2026-12-24T${clock}:00+01:00` });
  await pill(opened.page).click();
  return opened;
}
const valueNow = async (page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  return +(await chart(page).getAttribute('aria-valuenow'));
};
const clickAt = async (page, minute, off = 0) => {
  const { x, y } = await chartPoint(chart(page), minute);
  await page.mouse.click(x + off, y);
  return valueNow(page);
};

test('the line catches the present minute from both sides, with the mouse, and the clock moves it', async () => {
  const { page, context, errors } = await openChart('21:12', NARROW);
  for (const off of [7, -7]) {
    await dragTo(page, chart(page), AT_2112 + Math.sign(off) * 90);
    assert.match(await pill(page).textContent(), /scelta/);
    await dragTo(page, chart(page), AT_2112, off);
    await pillSays(page, '21:12 adesso');
  }
  // Just out of the catch, a step on that side of it.
  assert.equal(await clickAt(page, AT_2112, 10), 21 * 60 + 15);
  assert.equal(await clickAt(page, AT_2112, -10), 21 * 60 + 10);
  assert.equal(await clickAt(page, AT_2112, 3), AT_2112);
  await page.clock.runFor('01:00');
  await pillSays(page, '21:13 adesso');
  assert.equal(await chart(page).getAttribute('aria-valuetext'), '21:13');
  assert.deepEqual(errors, []);
  await context.close();
});

test('near the present every step of 5 minutes can still be chosen, on a phone of 360', async () => {
  const { page, context } = await openChart('21:12', NARROW);
  const { x, y } = await chartPoint(chart(page), AT_2112);
  const seen = [];
  for (let off = -40; off <= 40; off++) {
    await page.mouse.click(x + off, y);
    seen.push(await valueNow(page));
  }
  assert.deepEqual(
    seen,
    seen.toSorted((a, b) => a - b),
  );
  const steps = [...new Set(seen)];
  for (let t = 20 * 60 + 40; t <= 21 * 60 + 40; t += 5) assert.ok(steps.includes(t), `${t}: ${steps}`);
  assert.deepEqual(
    steps.filter((t) => t % 5),
    [AT_2112],
  );
  // The present takes 16 pixels of the finger.
  assert.ok(seen.filter((t) => t === AT_2112).length >= 15);
  await context.close();
});

test('a finger catches the present minute, dragged from both sides or tapped', async () => {
  const { page, context, errors } = await openChart('21:12', NARROW);
  const session = await context.newCDPSession(page);
  const here = await chartPoint(chart(page), AT_2112);
  const touch = (type, x) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y: here.y }],
    });
  for (const side of [1, -1]) {
    await page.touchscreen.tap(here.x + side * 80, here.y);
    await planOf(page).locator('.time-pill.dark').waitFor();
    await touch('touchStart', here.x + side * 80);
    for (const off of [60, 40, 20, 6]) await touch('touchMove', here.x + side * off);
    await touch('touchEnd');
    await pillSays(page, '21:12 adesso');
  }
  await page.touchscreen.tap(here.x + 80, here.y);
  await planOf(page).locator('.time-pill.dark').waitFor();
  await page.touchscreen.tap(here.x - 6, here.y);
  await pillSays(page, '21:12 adesso');
  assert.deepEqual(errors, []);
  await context.close();
});

test('with the keys the present minute is a stop, in order', async () => {
  const { page, context, errors } = await openChart();
  for (const [key, shown] of [
    ['ArrowRight', '21:15 scelta'],
    ['ArrowLeft', '21:12 adesso'],
    ['ArrowDown', '21:10 scelta'],
    ['ArrowUp', '21:12 adesso'],
    ['ArrowLeft', '21:10 scelta'],
    ['ArrowLeft', '21:05 scelta'],
    ['PageUp', '21:12 adesso'],
    ['PageDown', '20:45 scelta'],
    ['PageUp', '21:12 adesso'],
    ['PageUp', '21:40 scelta'],
    ['PageDown', '21:12 adesso'],
    ['Home', '19:30 scelta'],
  ]) {
    await step(page, key, 1);
    await pillSays(page, shown);
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('a present minute next to an end of the chart is caught, and the end can still be chosen', async () => {
  let session = await openChart('19:32', NARROW);
  const from = +(await chart(session.page).getAttribute('aria-valuemin'));
  const to = +(await chart(session.page).getAttribute('aria-valuemax'));
  assert.equal(await clickAt(session.page, from, -8), from);
  assert.equal(await clickAt(session.page, from + 2, 5), from + 2);
  assert.equal(await clickAt(session.page, from, -8), from);
  await session.context.close();
  const hhmm = (t) => [Math.floor(t / 60) % 24, t % 60].map((n) => String(n).padStart(2, '0')).join(':');
  session = await openChart(hhmm(to - 3), NARROW);
  assert.equal(+(await chart(session.page).getAttribute('aria-valuemax')), to);
  assert.equal(await clickAt(session.page, to - 3, -5), to - 3);
  assert.equal(await clickAt(session.page, to, 9), to);
  assert.equal(await clickAt(session.page, to - 3), to - 3);
  await step(session.page, 'ArrowRight', 1);
  assert.equal(await valueNow(session.page), to);
  await step(session.page, 'ArrowLeft', 1);
  assert.equal(await valueNow(session.page), to - 3);
  assert.deepEqual(session.errors, []);
  await session.context.close();
});

test('on another day there is nothing to catch', async () => {
  const state = await timedState(browser, { date: '2026-12-31' });
  const { page, context, errors } = await openTimed(browser, { ...NARROW, state, now: '2026-12-24T21:12:00+01:00' });
  await pill(page).click();
  const { x, y } = await chartPoint(chart(page), AT_2112);
  for (let off = -8; off <= 8; off += 2) {
    await page.mouse.click(x + off, y);
    assert.equal((await valueNow(page)) % 5, 0);
  }
  await dragTo(page, chart(page), 21 * 60 + 10);
  await step(page, 'ArrowRight', 1);
  await pillSays(page, '21:15 scelta');
  assert.equal(await back(page).count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});
