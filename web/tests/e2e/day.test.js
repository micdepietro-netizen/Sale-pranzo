// The capsule and "Controlli" speak of the whole evening, not of one instant.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import timed from './timed.cjs';

const { launch } = browserHelpers;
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
const capsule = (page) => planOf(page).locator('.evening-name');
const says = (page, text) =>
  page.waitForFunction((t) => document.querySelector('.evening-state > span:last-child').textContent === t, text);
const listed = async (page) => (await page.locator('.checks .row-text').allTextContents()).map((text) => text.trim());

for (const [device, options] of [
  ['a phone', PHONE],
  ['a tablet', TABLET],
]) {
  test(`on ${device} tables used in turn do not overlap, and a late group is a problem`, async () => {
    const { page, context, errors } = await openTimed(browser, options);
    await says(page, 'R5: in ritardo');
    // Red is Colombo alone, with no "!" of a fault of the plan.
    const red = await planOf(page)
      .locator('.table.bad')
      .evaluateAll((all) => all.map((e) => e.dataset.table));
    assert.deepEqual(red, ['R5']);
    assert.equal(await planOf(page).locator('.alarm').count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test(`on ${device} a problem of later in the evening is said now, and a touch on it goes there`, async () => {
    const state = await timedState(browser);
    // Neri sits down at 21:50 at a table pushed against its neighbour.
    state.tables.find((t) => t.p === 18).y += 120;
    state.stock = undefined;
    state.sim.stock = 40;
    const { page, context, errors } = await openTimed(browser, { ...options, state });
    await page.waitForFunction(() =>
      /^\d+ problemi$/.test(document.querySelector('.evening-state').textContent.slice(1)),
    );
    await capsule(page).click();
    const rows = await listed(page);
    assert.ok(rows.includes('Servono 51 tavoli da 80 × 80, ne avete 40'), rows.join('\n'));
    assert.ok(rows.includes('R5: Colombo doveva liberare alle 20:45'), rows.join('\n'));
    const close = rows.find((r) => /^Q2 e Q4: (solo \d+ cm di passaggio|sovrapposti)$/.test(r));
    assert.ok(close, rows.join('\n'));
    assert.equal(new Set(rows).size, rows.length);
    // Neri's table does not stand at 21:10: the plan goes to when it does.
    await page.locator('.checks .row', { hasText: close }).click();
    await page.waitForFunction(() => document.querySelector('#section-plan .time-pill b').textContent === '21:50');
    assert.match(await planOf(page).locator('[data-table="Q2"]').getAttribute('class'), /\bbad\b/);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('who waits for a table still taken is named with it, and a touch goes there', async () => {
  const state = await timedState(browser);
  // Gallo, after Colombo at R5, booked at 21:00; at 21:10 Colombo is still there.
  state.res.find((r) => r.n === 'Gallo').t = '21:00';
  const { page, context, errors } = await openTimed(browser, { ...PHONE, state });
  await says(page, '2 problemi');
  await capsule(page).click();
  const rows = await listed(page);
  assert.ok(rows.includes('R5: Gallo attende, prenotazione 21:00'), rows.join('\n'));
  assert.ok(rows.includes('R5: Colombo doveva liberare alle 20:45'), rows.join('\n'));
  assert.equal(rows.filter((r) => r.includes('non è pronto')).length, 0, rows.join('\n'));
  await page.locator('.checks .row', { hasText: 'Gallo attende' }).click();
  await page.locator('.checks').waitFor({ state: 'detached' });
  assert.match(await planOf(page).locator('[data-table="R5"]').getAttribute('aria-label'), /in ritardo/);
  assert.deepEqual(errors, []);
  await context.close();
});
