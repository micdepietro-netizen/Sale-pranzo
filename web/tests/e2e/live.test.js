// Live, the section of the waiter: it opens with the app, only looks at the
// plan, and marks who has arrived and who has left.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import liveHelpers from './live.cjs';
import timed from './timed.cjs';

const { launch, openApp, idle, fingers } = browserHelpers;
const { live, row, openList, mark } = liveHelpers;
const { PHONE, TABLET, timedState, openTimed } = timed;

const NARROW = { viewport: { width: 360, height: 740 }, device: { hasTouch: true, isMobile: true } };
const ANDROID = { viewport: { width: 412, height: 839 }, device: { hasTouch: true, isMobile: true } };
const MOUSE = { viewport: { width: 1280, height: 800 } };

let browser;
before(async () => (browser = await launch()));
after(() => browser.close());

async function open({ size = PHONE, ...options } = {}) {
  return openTimed(browser, { ...size, live: true, ...options });
}

async function end({ errors, context }) {
  assert.deepEqual(errors, []);
  await context.close();
}

const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
const group = async (page, name) => (await saved(page)).res.find((r) => r.n === name);
const tab = (page, name) => page.getByRole('tab', { name, exact: true });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const sheet = (page) => page.getByRole('dialog');
const table = (page, name) => live(page).locator(`.plan [data-table="${name}"]`);
const view = (page) =>
  live(page)
    .locator('.plan > g')
    .evaluate((g) => getComputedStyle(g).transform);
/** The view once it has stopped moving. */
async function still(page) {
  let last;
  for (;;) {
    const now = await view(page);
    if (now === last) return now;
    last = now;
    await page.waitForTimeout(250);
  }
}

async function middle(page, name) {
  const box = await table(page, name).locator('.top').boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
async function tap(page, name) {
  const at = await middle(page, name);
  await page.touchscreen.tap(at.x, at.y);
}

/** The groups of the list, each with the names of its rows. */
const listed = (page) =>
  live(page)
    .locator('.live-groups section')
    .evaluateAll((all) =>
      all.map((s) => [
        s.querySelector('h2').textContent,
        s.querySelector('header span').textContent,
        [...s.querySelectorAll('li b')].map((b) => b.textContent),
      ]),
    );

test('the app opens on Live at every start, the first of the five names', async () => {
  const app = await open();
  const { page } = app;
  const names = await page.getByRole('tab').allInnerTexts();
  assert.deepEqual(names, ['Live', 'Pianta', 'Prenotazioni', 'Serata', 'Altro']);
  assert.equal(await tab(page, 'Live').getAttribute('aria-selected'), 'true');
  for (const name of ['Pianta', 'Prenotazioni', 'Serata', 'Altro']) {
    await tab(page, name).click();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await idle(page);
    assert.equal(await tab(page, 'Live').getAttribute('aria-selected'), 'true', 'after ' + name);
  }
  // Coming back from the background is not a start.
  await tab(page, 'Serata').click();
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  assert.equal(await tab(page, 'Serata').getAttribute('aria-selected'), 'true');
  // Back goes to Live, and from there closes the app.
  assert.equal(await page.evaluate(() => window.appBack()), true);
  assert.equal(await tab(page, 'Live').getAttribute('aria-selected'), 'true');
  assert.equal(await page.evaluate(() => window.appBack()), false);
  await end(app);
});

for (const [name, size] of [
  ['360 x 740', NARROW],
  ['412 x 839', ANDROID],
  ['a small tablet', { viewport: { width: 960, height: 600 }, device: { hasTouch: true, isMobile: true } }],
]) {
  test(`the five names stay whole, also with large text, ${name}`, async () => {
    const app = await open({ size });
    const { page } = app;
    for (const large of [false, true]) {
      if (large) await page.addStyleTag({ content: 'html { font-size: 130% }' });
      const cut = await page
        .getByRole('tab')
        .locator('span:last-child')
        .evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent));
      assert.deepEqual(cut, []);
    }
    await end(app);
  });
}

test('at the top the evening, the present minute, the two views and the rooms', async () => {
  const app = await open({ size: NARROW });
  const { page } = app;
  const top = live(page).locator('.top-row');
  assert.match(await top.textContent(), /24\/12.*R5: in ritardo.*21:10adesso/);
  assert.equal(await top.getByRole('button').count(), 0, 'nothing opens from the capsule');
  const views = live(page).getByRole('radiogroup', { name: 'Live' });
  assert.equal(await views.getByRole('radio', { name: 'Pianta' }).getAttribute('aria-checked'), 'true');
  const box = await views.boundingBox();
  assert.ok(box.x + box.width <= 360, 'the selector is on screen');
  assert.ok(await live(page).getByRole('group', { name: 'Sale', exact: true }).isVisible());

  // The choice is kept while the app is open.
  await views.getByRole('radio', { name: 'Elenco' }).click();
  await tab(page, 'Pianta').click();
  await tab(page, 'Live').click();
  assert.equal(await views.getByRole('radio', { name: 'Elenco' }).getAttribute('aria-checked'), 'true');
  await end(app);
});

test('nothing on the plan of Live moves or changes a table, with fingers or keys', async () => {
  const app = await open();
  const { page } = app;
  const before = await saved(page);
  for (const name of ['Annulla', 'Aggiungi tavolo', 'Zona libera', 'Mostra passaggi e distanze', 'Disponi i tavoli']) {
    assert.equal(await button(live(page), name).count(), 0, name);
  }
  assert.equal(await live(page).locator('.distances .distance').count(), 0);
  assert.equal(await live(page).locator('.zone[tabindex]').count(), 0);

  const touch = await fingers(page);
  const start = await still(page);
  const from = await middle(page, 'Q4');
  await touch.drag(from, { x: from.x + 60, y: from.y - 40 });
  assert.notEqual(await still(page), start, 'the finger pans the plan');
  // A table just touched is dragged in Pianta: not here.
  await tap(page, 'Q2');
  await sheet(page).waitFor();
  const at = await middle(page, 'Q2');
  await touch.drag(at, { x: at.x + 50, y: at.y + 30 });
  await touch.doubleTap(await middle(page, 'Q2'));
  await table(page, 'Q2').focus();
  for (const key of ['ArrowLeft', 'ArrowDown', 'Delete', 'Backspace', 'r', 'Enter']) await page.keyboard.press(key);
  assert.deepEqual((await saved(page)).tables, before.tables);
  assert.equal((await saved(page)).zones.length, before.zones.length);
  await end(app);
});

test('nor with the mouse', async () => {
  const app = await open({ size: MOUSE });
  const { page } = app;
  const before = await saved(page);
  const from = await middle(page, 'Q4');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 80, from.y + 40, { steps: 5 });
  await page.mouse.up();
  await table(page, 'Q4').dblclick();
  await sheet(page).waitFor();
  await page.keyboard.press('Delete');
  await page.keyboard.press('ArrowLeft');
  assert.deepEqual((await saved(page)).tables, before.tables);
  await end(app);
});

test('a touched table has its sheet, with the buttons of its group and nothing of the table', async () => {
  const app = await open();
  const { page } = app;
  const start = await still(page);
  // High on the plan: the view does not move.
  await tap(page, 'R5');
  const panel = sheet(page);
  await panel.getByText('Doveva liberare alle 20:45').waitFor();
  await panel.getByText('Qui alle 21:50 arriva Gallo, in 5.').waitFor();
  assert.equal(await panel.locator('h2').textContent(), 'Colombo');
  assert.equal(await panel.locator('.panel-title p').textContent(), '6 persone alle 19:30');
  assert.equal(await table(page, 'R5').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(
    await panel
      .getByRole('button')
      .evaluateAll((all) => all.map((b) => b.getAttribute('aria-label') ?? b.innerText.trim())),
    ['Chiudi', 'Andato via'],
  );
  assert.equal(await still(page), start);
  await button(panel, 'Andato via').click();
  await button(panel, 'È ancora qui').waitFor();
  assert.equal((await group(page, 'Colombo')).left, 1270);
  await button(panel, 'È ancora qui').click();
  await button(panel, 'Andato via').waitFor();
  assert.equal((await group(page, 'Colombo')).left, undefined);

  await button(panel, 'Chiudi').click();
  await panel.waitFor({ state: 'detached' });
  await tap(page, 'R5');
  await panel.waitFor();
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'detached' });
  await tap(page, 'R5');
  await panel.waitFor();
  assert.equal(await page.evaluate(() => window.appBack()), true);
  await panel.waitFor({ state: 'detached' });
  await table(page, 'R5').focus();
  await page.keyboard.press('Enter');
  await panel.waitFor();
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'detached' });
  await tap(page, 'R5');
  await panel.waitFor();
  // Outside the rooms: the empty plan.
  await page.touchscreen.tap(12, 430);
  await panel.waitFor({ state: 'detached' });
  await end(app);
});

test('a group seated by the clock has both buttons; a free table and one in riassetto none', async () => {
  const app = await open();
  const { page } = app;
  const panel = sheet(page);
  await tap(page, 'Q2');
  await button(panel, 'Arrivato').waitFor();
  assert.equal(await button(panel, 'Andato via').count(), 1);
  for (const [name, title] of [
    ['R2', 'Tavolo libero'],
    ['R4', 'Riassetto'],
  ]) {
    const id = name === 'R4' ? await live(page).locator('.plan .table.reset').getAttribute('data-table') : name;
    await tap(page, id);
    await panel.getByRole('heading', { name: title }).waitFor();
    assert.equal(await panel.getByRole('button').count(), 1, 'only X');
  }
  await end(app);
});

test('a table that the sheet would cover comes out from under it, and the view goes back', async () => {
  const app = await open();
  const { page } = app;
  const start = await still(page);
  await tap(page, 'Q7');
  await button(sheet(page), 'Arrivato').waitFor();
  await still(page);
  const bottom = async () => {
    const box = await table(page, 'Q7').locator('.top').boundingBox();
    return box.y + box.height;
  };
  assert.ok((await bottom()) < (await sheet(page).boundingBox()).y);
  await button(sheet(page), 'Chiudi').click();
  assert.equal(await still(page), start);
  await end(app);
});

test('the list: who is late, who is to arrive, who sits and who has gone', async () => {
  const state = await timedState(browser);
  Object.assign(
    state.res.find((r) => r.n === 'Testa'),
    { left: 1240 },
  );
  const app = await open({ state });
  const { page } = app;
  await openList(page);
  assert.equal(await live(page).locator('.bookings-title p').textContent(), '21:10, 85 seduti');
  const groups = await listed(page);
  assert.deepEqual(
    groups.map(([title, count]) => [title, count]),
    [
      ['In ritardo', '1 gruppo'],
      ['Da arrivare', '6 gruppi'],
      ['Seduti', '11 gruppi'],
      ['Andati via', '1 gruppo'],
    ],
  );
  assert.deepEqual(groups[1][2], ['Giordano', 'Marino', 'Bruno', 'Gallo', 'Conti', 'Neri']);
  assert.equal(await row(page, 'Giordano').locator('small').textContent(), '9 persone alle 21:00');
  assert.equal(await row(page, 'Colombo').locator('small').textContent(), '6 persone, fino alle 20:45');
  assert.equal(await row(page, 'Testa').locator('small').textContent(), '4 persone, andato via alle 20:40');
  assert.equal(await row(page, 'Riva').getByRole('button').textContent(), 'Arrivato');
  assert.ok(await row(page, 'Gallo').getByText('Colombo risulta andato via', { exact: true }).isVisible());

  // A press is one step: Gallo sit down, Colombo have gone, one "Annulla" undoes both.
  await mark(page, 'Gallo', 'Arrivato');
  assert.equal((await group(page, 'Gallo')).arr, 1270);
  assert.equal((await group(page, 'Colombo')).left, 1270);
  assert.equal(await row(page, 'Gallo').getByRole('button').textContent(), 'Andato via');
  assert.equal(await row(page, 'Colombo').getByRole('button').count(), 0);
  assert.ok(await row(page, 'Colombo').getByText('Al suo tavolo ora c’è Gallo', { exact: true }).isVisible());
  await tab(page, 'Pianta').click();
  await button(page, 'Annulla').click();
  assert.equal((await group(page, 'Gallo')).arr, undefined);
  assert.equal((await group(page, 'Colombo')).left, undefined);

  await mark(page, 'Riva', 'Arrivato');
  await mark(page, 'Riva', 'Andato via');
  await mark(page, 'Riva', 'È ancora qui');
  const riva = await group(page, 'Riva');
  assert.equal(riva.arr, 1270);
  assert.equal(riva.left, undefined);
  await end(app);
});

test('on a tablet the plan and the list are both there, and a touched table takes its place', async () => {
  const app = await open({ size: TABLET });
  const { page } = app;
  assert.equal(await live(page).getByRole('radio').count(), 0);
  const list = live(page).getByRole('region', { name: 'Live', exact: true });
  await list.getByText('21:10, 85 seduti').waitFor();
  await tap(page, 'Q7');
  await button(sheet(page), 'Arrivato').click();
  await button(sheet(page), 'Andato via').waitFor();
  assert.equal(await list.count(), 0);
  await button(sheet(page), 'Chiudi').click();
  await row(page, 'Giordano').getByRole('button', { name: 'Andato via' }).click();
  assert.equal((await group(page, 'Giordano')).left, 1270);
  await end(app);
});

test('an evening of another day has no buttons, and everybody is to arrive', async () => {
  const state = await timedState(browser, { date: '2026-12-31' });
  const app = await open({ state });
  const { page } = app;
  assert.equal(await live(page).locator('.time-pill').count(), 0);
  await live(page).locator('.plan [data-table]').first().focus();
  await page.keyboard.press('Enter');
  assert.equal(await sheet(page).getByRole('button').count(), 1, 'only X');
  await page.keyboard.press('Escape');
  await openList(page);
  assert.deepEqual(
    (await listed(page)).map(([title]) => title),
    ['Da arrivare'],
  );
  assert.equal(await live(page).locator('.live-groups button').count(), 0);
  await end(app);
});

test('at the first start the sample groups are there to look at', async () => {
  const app = await openApp(browser, { ...ANDROID, live: true });
  const { page } = app;
  assert.equal(await tab(page, 'Live').getAttribute('aria-selected'), 'true');
  assert.equal(await live(page).locator('.plan [data-table]').count(), (await saved(page)).tables.length);
  await openList(page);
  assert.deepEqual(
    (await listed(page)).map(([title, count]) => [title, count]),
    [['Da arrivare', '17 gruppi']],
  );
  assert.equal(await live(page).locator('.live-groups button').count(), 0);
  await end(app);
});

test('the cards of Pianta and Prenotazioni say who is late, and mark nobody', async () => {
  const app = await open();
  const { page } = app;
  const none = async () => {
    await sheet(page).getByText('Doveva liberare alle 20:45').waitFor();
    for (const name of ['Arrivato', 'Andato via', 'È ancora qui']) {
      assert.equal(await button(sheet(page), name).count(), 0, name);
    }
  };
  await tab(page, 'Pianta').click();
  await page.locator('#section-plan .plan [data-table="R5"]').focus();
  await page.keyboard.press('Enter');
  await none();
  await page.keyboard.press('Escape');
  await tab(page, 'Prenotazioni').click();
  await page.locator('#section-bookings').getByText('Colombo', { exact: true }).click();
  await none();
  await end(app);
});
