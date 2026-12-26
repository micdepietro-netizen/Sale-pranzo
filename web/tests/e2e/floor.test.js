// The plan at the minute: the tables standing then, each with what it is doing.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import timed from './timed.cjs';

const { fingers, launch, openCard } = browserHelpers;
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
const table = (page, id) => planOf(page).locator(`[data-table="${id}"]`);
const label = (page, id) => table(page, id).getAttribute('aria-label');
const classes = (page, id) => table(page, id).getAttribute('class');
/** Chooses a minute with the chart, then closes it. */
export async function goTo(page, value) {
  await planOf(page).locator('.time-pill').click();
  const chart = planOf(page).getByRole('slider', { name: 'Ora della serata' });
  await chart.focus();
  const minutes = (t) => t.split(':').reduce((h, m) => +h * 60 + +m);
  await page.keyboard.press('Home');
  for (let t = minutes('19:30'); t < minutes(value); t += 5) await page.keyboard.press('ArrowRight');
  await planOf(page).locator('.time-pill').click();
}

for (const [device, options] of [
  ['a phone', PHONE],
  ['a tablet', TABLET],
]) {
  test(`on ${device} each table says who sits, is late or expected, or when it is next used`, async () => {
    const { page, context, errors } = await openTimed(browser, options);
    // 17 places, two of them used twice: one record for each place.
    assert.equal(await planOf(page).locator('[data-table]').count(), 17);
    const ids = await planOf(page)
      .locator('[data-table]')
      .evaluateAll((all) => all.map((e) => e.dataset.table));
    assert.equal(new Set(ids).size, 17);
    assert.equal(await label(page, 'Q1'), 'Q1, Santoro, 14 persone, 16 posti, fisso');
    // Marked arrived and past its time: red, with its name, until marked gone.
    assert.equal(await label(page, 'R5'), 'R5, Colombo, 6 persone, in ritardo');
    assert.match(await classes(page, 'R5'), /\bbad\b/);
    // Due at 21:00 and not marked: waited for, on a white table.
    assert.equal(await label(page, 'Q7'), 'Q7, 9 posti, attesi Giordano, 9 persone');
    assert.match(await classes(page, 'Q7'), /\bfree\b/);
    assert.equal(await table(page, 'Q7').getByText('Giordano').count(), 1);
    // Free now, used later.
    assert.equal(await label(page, 'R1'), 'R1, 8 posti, libero, occupato dalle 21:40');
    assert.equal(await table(page, 'R1').getByText('alle 21:40').count(), 1);
    // Ferri is due out at 21:30: at 21:35 the table is being tidied.
    await goTo(page, '21:35');
    assert.equal(await label(page, 'Q2'), 'Q2, riassetto');
    assert.match(await classes(page, 'Q2'), /\breset\b/);
    assert.equal(await table(page, 'Q2').getByText('riassetto').count(), 1);
    assert.equal(await label(page, 'Q7'), 'Q7, Giordano, 9 persone');
    await goTo(page, '22:05');
    assert.equal(await label(page, 'Q2'), 'Q2, Neri, 10 persone');
    assert.equal(await planOf(page).locator('[data-table]').count(), 17);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('a table taken by another record stays touched when the time passes to it', async () => {
  const { page, context, errors } = await openTimed(browser, TABLET);
  await planOf(page).locator('.time-pill').click();
  await openCard(table(page, 'Q2'));
  assert.ok(await page.getByRole('heading', { name: 'Ferri' }).isVisible());
  const chart = planOf(page).getByRole('slider', { name: 'Ora della serata' });
  await chart.focus();
  await page.keyboard.press('End');
  assert.ok(await page.getByRole('heading', { name: 'Neri' }).isVisible());
  assert.equal(await table(page, 'Q2').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(errors, []);
  await context.close();
});

/** The records of the saved evening whose modules start where those of group p do. */
const records = (page, p) =>
  page.evaluate((id) => {
    const { tables } = JSON.parse(localStorage.getItem('simSale2'));
    const mine = tables.find((t) => t.p === id);
    const other = { 2: 18, 18: 2 }[id];
    return [mine, tables.find((t) => t.p === other)].map((t) => t && [t.x, t.y, t.rot, !!t.lock]);
  }, p);

for (const [device, options] of [
  ['a phone', PHONE],
  ['a tablet', TABLET],
]) {
  test(`on ${device} a table used twice is dragged, fixed and deleted as one, and Annulla brings all back`, async () => {
    const { page, context, errors } = await openTimed(browser, options);
    const was = await records(page, 2);
    assert.deepEqual(was[0], was[1]);
    await openCard(table(page, 'Q2'));
    // On a phone the plan moves to bring the table out from the sheet: its end
    // is waited for, as a slow computer is still moving it here.
    let box = null;
    for (let same = 0, last = ''; same < 3;) {
      box = await table(page, 'Q2').boundingBox();
      const now = JSON.stringify(box);
      same = now === last ? same + 1 : 0;
      last = now;
      await page.waitForTimeout(80);
    }
    // A tablet darkens the plan under the card: it is closed to drag the table.
    const tablet = options.viewport.width > 600;
    if (tablet) await page.getByRole('dialog').getByRole('button', { name: 'Chiudi' }).click();
    const finger = await fingers(page);
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    // Marked again: a finger drags a marked table, and moves the plan from another.
    if (tablet) await finger.tap(from);
    await finger.drag(from, { x: from.x + 40, y: from.y }, 8);
    await page.waitForFunction(
      (x) => JSON.parse(localStorage.getItem('simSale2')).tables.find((t) => t.p === 2).x !== x,
      was[0][0],
    );
    const moved = await records(page, 2);
    assert.deepEqual(moved[0], moved[1]);
    if (tablet) await openCard(table(page, 'Q2'));
    await page.getByRole('button', { name: 'Fissa', exact: true }).click();
    assert.deepEqual(
      (await records(page, 2)).map((r) => r[3]),
      [true, true],
    );
    await page.getByRole('button', { name: 'Elimina', exact: true }).click();
    // The place is empty, and the names follow.
    assert.equal(await planOf(page).locator('[data-table]').count(), 16);
    assert.deepEqual(
      await page.evaluate(
        () => JSON.parse(localStorage.getItem('simSale2')).tables.filter((t) => [2, 18].includes(t.p)).length,
      ),
      0,
    );
    // Fixing is not a step of "Annulla": the delete, then the drag.
    await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    assert.deepEqual(
      (await records(page, 2)).map((r) => r.slice(0, 3)),
      was.map((r) => r.slice(0, 3)),
    );
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('on a tablet the legend says who sits of the seats, room by room, at the minute shown', async () => {
  const { page, context, errors } = await openTimed(browser, TABLET);
  const rows = () => planOf(page).locator('.legend li').allTextContents();
  // At 21:10 Colombo is late and still counts, Giordano is waited for and does not.
  assert.deepEqual(await rows(), ['Saletta6 su 6', 'Rettangolare19 su 46', 'Quadrata60 su 75']);
  await goTo(page, '22:05');
  assert.deepEqual(await rows(), ['Saletta3 su 6', 'Rettangolare36 su 46', 'Quadrata69 su 75']);
  assert.deepEqual(errors, []);
  await context.close();
});

test('on a phone the room buttons keep the seats', async () => {
  const { page, context } = await openTimed(browser);
  for (const name of ['Saletta 6', 'Rettangolare 46', 'Quadrata 75']) {
    assert.equal(await page.getByRole('button', { name, exact: true }).count(), 1, name);
  }
  await context.close();
});

test('a minute that passes under a dragged table waits for the drop, which lets go of a table gone', async () => {
  const { page, context, errors } = await openTimed(browser, TABLET);
  const box = await table(page, 'Q2').boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 20, y, { steps: 5 });
  await page.waitForTimeout(200);
  // Ferri's record ends at 21:50, when Neri's takes its place.
  await page.clock.setSystemTime(new Date('2026-12-24T21:55:00+01:00'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.mouse.move(x + 30, y, { steps: 3 });
  await page.waitForTimeout(200);
  assert.equal(await planOf(page).locator('.time-pill b').textContent(), '21:10');
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('#section-plan .time-pill b').textContent === '21:55');
  // The record standing there now, of Neri, is the one marked, and a drag opens no card.
  await page.waitForFunction(() => {
    const marked = document.querySelector('#section-plan [data-table][aria-pressed="true"]');
    return marked && JSON.parse(localStorage.getItem('simSale2')).tables[marked.dataset.index].p === 18;
  });
  assert.equal(await page.getByRole('heading', { name: 'Neri' }).count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Stampa prints the tables standing at the minute shown, with that time', async () => {
  const { page, context, errors } = await openTimed(browser, TABLET);
  await goTo(page, '22:05');
  await page.evaluate(() => (window.print = () => {}));
  await page.getByRole('button', { name: 'Stampa' }).click();
  const view = page.locator('#printView');
  assert.equal(await view.locator('h1').first().textContent(), 'Disposizione 24/12 alle 22:05');
  assert.equal(await view.locator('.table').count(), 17);
  const rows = await view.locator('tbody tr').allTextContents();
  assert.equal(rows.length, 17);
  // Neri's record stands now, Ferri's is gone, and nothing is said to overlap.
  assert.ok(rows.some((r) => r.startsWith('Q2') && r.includes('Neri')));
  assert.ok(!rows.some((r) => r.includes('Ferri') || r.includes('Sovrapposto')));
  assert.deepEqual(errors, []);
  await context.close();
});

for (const [device, options] of [
  ['a phone', PHONE],
  ['a tablet', TABLET],
]) {
  test(`on ${device} a table put beside later takes no chair away before it stands`, async () => {
    const state = await timedState(browser);
    // At 21:40 a module is set against Villa's table of 4 (R8).
    const mine = state.tables.find((t) => t.p === 8);
    state.tables.push({ ...mine, x: mine.x + 80, p: null, pp: undefined, s: 1300 });
    const { page, context, errors } = await openTimed(browser, { ...options, state });
    assert.equal(await label(page, 'R8'), 'R8, Villa, 4 persone');
    assert.equal(await table(page, 'R8').locator('.chair').count(), 4);
    if (device === 'a phone') {
      assert.equal(await page.getByRole('button', { name: 'Rettangolare 46', exact: true }).count(), 1);
    } else {
      assert.match((await planOf(page).locator('.legend li').allTextContents()).join(), /su 46/);
    }
    // With the keys: on a phone R8 is out of sight.
    await table(page, 'R8').focus();
    await page.keyboard.press('Enter');
    const panel = page.getByRole('dialog').or(page.locator('.panel')).first();
    assert.ok(await panel.getByText('4 persone alle 20:30').isVisible());
    assert.equal(await panel.getByText(/3 posti/).count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('the card of a late group has the red of its table, that of the others the color of the room', async () => {
  const { page, context, errors } = await openTimed(browser, TABLET);
  const paint = (locator, property) => locator.evaluate((e, p) => getComputedStyle(e)[p], property);
  const badge = planOf(page).locator('.badge');
  const found = {};
  for (const [id, name] of [
    ['R5', 'Colombo'],
    ['R6', 'Ricci'],
  ]) {
    await table(page, id).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('dialog', { name }).or(page.getByRole('region', { name })).first().waitFor();
    assert.equal(await badge.innerText(), id);
    found[id] = await paint(badge, 'backgroundColor');
    assert.equal(found[id], await paint(table(page, id).locator('.top'), 'fill'));
    // The next table is out of reach under the card.
    await page.keyboard.press('Escape');
  }
  assert.notEqual(found.R5, found.R6);
  assert.deepEqual(errors, []);
  await context.close();
});

/** What tells the state of each table: the look of its top and of its chairs. */
const looks = (panel) =>
  panel.locator('.plan').evaluate((plan) => {
    const all = [...plan.querySelectorAll('[data-table]')].map((t) => {
      const top = getComputedStyle(t.querySelector('.top'));
      const chairs = [...t.querySelectorAll('.chair')].map((c) => {
        const { opacity, fill, stroke } = getComputedStyle(c);
        return [opacity, fill, stroke].join();
      });
      return [t.dataset.table, [top.fill, top.stroke, ...new Set(chairs)]];
    });
    return Object.fromEntries(all.sort(([a], [b]) => a.localeCompare(b)));
  });
const chairsOf = (locator) => locator.locator('.chair').first();
const opacity = (locator) => locator.evaluate((e) => getComputedStyle(e).opacity);

for (const colorScheme of ['light', 'dark']) {
  test(`${colorScheme}: Pianta and Serata draw the same minute in the same way`, async () => {
    const options = { ...TABLET, device: { ...TABLET.device, colorScheme } };
    const { page, context, errors } = await openTimed(browser, options);
    await goTo(page, '21:35');
    const pianta = await looks(planOf(page));
    assert.equal(Object.keys(pianta).length, 17);
    await page.getByRole('tab', { name: 'Serata' }).click();
    const serata = page.getByRole('tabpanel', { name: 'Serata' });
    await serata.locator('.evening-capsule').getByText('21:35').waitFor();
    assert.deepEqual(await looks(serata), pianta);
    // Pale where nobody sits, full where somebody does, also past its time.
    const pale = await opacity(chairsOf(serata.locator('[data-table="R1"]')));
    assert.ok(+pale < 1, pale);
    await page.getByRole('tab', { name: 'Pianta' }).click();
    for (const [id, state] of [
      ['R1', 'free'],
      ['Q2', 'reset'],
    ]) {
      assert.match(await classes(page, id), new RegExp(`\\b${state}\\b`));
      assert.equal(await opacity(chairsOf(table(page, id))), pale, id);
      // Touched, its chairs are all there.
      await table(page, id).focus();
      await page.keyboard.press('Enter');
      assert.equal(await table(page, id).getAttribute('aria-pressed'), 'true');
      assert.equal(await opacity(chairsOf(table(page, id))), '1', `${id} touched`);
      await page.keyboard.press('Escape');
    }
    for (const id of ['R5', 'Q1']) assert.equal(await opacity(chairsOf(table(page, id))), '1', id);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('without a time, and on paper, the chairs of a free table are full', async () => {
  const state = await timedState(browser);
  state.tables.find((t) => t.p === 4).p = null;
  const { page, context, errors } = await openTimed(browser, { ...TABLET, state });
  assert.ok(+(await opacity(chairsOf(table(page, 'R1')))) < 1);
  await page.evaluate(() => (window.print = () => {}));
  await page.getByRole('button', { name: 'Stampa' }).click();
  const free = page.locator('#printView .table.free .chair');
  assert.ok((await free.count()) > 0);
  assert.deepEqual(
    new Set(await free.evaluateAll((all) => all.map((c) => getComputedStyle(c).opacity))),
    new Set(['1']),
  );
  assert.deepEqual(errors, []);
  await context.close();

  // The same evening with nothing about the time.
  delete state.sim.date;
  state.tables = state.tables.filter((t) => t.s === undefined);
  state.tables.forEach((t) => delete t.e);
  state.res.forEach((r) => delete r.arr);
  const plain = await openTimed(browser, { ...TABLET, state });
  assert.equal(await planOf(plain.page).locator('.time-pill').count(), 0);
  assert.match(await classes(plain.page, 'R1'), /\bfree\b/);
  assert.equal(await opacity(chairsOf(table(plain.page, 'R1'))), '1');
  assert.deepEqual(plain.errors, []);
  await plain.context.close();
});
