// Live, the section of the waiter: it opens with the app, only looks at the
// plan, and marks who has arrived and who has left.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import liveHelpers from './live.cjs';
import timed from './timed.cjs';

const { launch, openApp, idle, fingers } = browserHelpers;
const { live, row, openList, settle, mark } = liveHelpers;
const { NOW, PHONE, TABLET, timedState, openTimed } = timed;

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
/**
 * From here the time of the page moves only with page.clock.runFor(): what is
 * done 250 ms apart is so also on a busy computer. Still 21:10.
 */
const freeze = (page) => page.clock.pauseAt(new Date('2026-12-24T21:10:50+01:00'));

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
  // Only the date and the time, then the dot with the number of who is late.
  assert.match(await top.locator('.capsule').first().textContent(), /^24\/1221:10, adesso$/);
  const late = top.getByRole('button', { name: 'R5: in ritardo' });
  assert.equal(await late.textContent(), '1');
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
    ['Chiudi', 'Andato via', 'Non ancora arrivato'],
  );
  assert.equal(await still(page), start);
  await settle(page);
  await button(panel, 'Andato via').click();
  await button(panel, 'È ancora qui').waitFor();
  assert.equal((await group(page, 'Colombo')).left, 1270);
  await settle(page);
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
  const state = await timedState(browser);
  state.res.find((r) => r.n === 'Conti').t = '22:30';
  const app = await open({ state });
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
  // Seated by the clock alone: it can only leave. Gone by the clock alone, "È
  // ancora qui" would change nothing: it has "Arrivato".
  const all = live(page).locator('.live-groups section').filter({ hasText: 'Seduti' }).getByRole('button');
  assert.deepEqual([...new Set(await all.allInnerTexts())], ['Andato via']);
  assert.equal(await row(page, 'Riva').getByRole('button').getAttribute('class'), 'second');
  assert.equal(await row(page, 'Testa').getByRole('button').textContent(), 'È ancora qui');
  // What "Arrivato" also does is said in the sheet, not here, where it reads as done.
  assert.equal(await live(page).getByText('risulta andato via').count(), 0);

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

  await mark(page, 'Riva', 'Andato via');
  assert.equal((await group(page, 'Riva')).left, 1270);
  await mark(page, 'Riva', 'È ancora qui');
  const riva = await group(page, 'Riva');
  assert.equal(riva.arr, undefined);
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
  await settle(page);
  await button(sheet(page), 'Arrivato').click();
  await button(sheet(page), 'Andato via').waitFor();
  assert.equal(await list.count(), 0);
  await button(sheet(page), 'Chiudi').click();
  await settle(page);
  await row(page, 'Giordano').getByRole('button', { name: 'Andato via' }).click();
  assert.equal((await group(page, 'Giordano')).left, 1270);
  await end(app);
});

test('an evening of another day has no buttons, and everybody is to arrive', async () => {
  const state = await timedState(browser, { date: '2026-12-31' });
  const app = await open({ state });
  const { page } = app;
  // The minute the plan shows, written as Pianta writes a chosen one.
  assert.match(await live(page).locator('.time-pill').innerText(), /^\d\d:\d\d\s*, scelta$/);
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

test('a gone group known only by the clock keeps "Arrivato"', async () => {
  const app = await open();
  const { page } = app;
  await openList(page);
  assert.equal(await row(page, 'Testa').getByRole('button').textContent(), 'Arrivato');
  await end(app);
});

/** A second press this long after the first, as a hand that taps twice. */
for (const gap of [80, 150, 250]) {
  for (const [kind, size] of [
    ['a phone', PHONE],
    ['a tablet', TABLET],
  ]) {
    test(`two presses ${gap} ms apart are one, ${kind}, sheet and list`, async () => {
      const app = await open({ size });
      const { page } = app;
      const touch = await fingers(page);
      const centre = async (locator) => {
        const box = await locator.boundingBox();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      };
      const twice = async (locator) => {
        await page.clock.runFor(600);
        const at = await centre(locator);
        await touch.tap(at);
        await page.clock.runFor(gap);
        await touch.tap(at);
        await page.clock.runFor(200);
      };
      await freeze(page);
      await tap(page, 'Q7');
      await twice(button(sheet(page), 'Arrivato'));
      const giordano = await group(page, 'Giordano');
      assert.deepEqual([giordano.arr, giordano.left], [1270, undefined], 'sheet');
      await button(sheet(page), 'Chiudi').click();
      await page.clock.runFor(100);
      if (size === PHONE) await openList(page);
      // The row leaves and the next one takes its place.
      await twice(row(page, 'Marino').getByRole('button'));
      assert.equal((await group(page, 'Marino')).arr, 1270, 'list');
      assert.equal((await group(page, 'Bruno')).arr, undefined, 'the next row');
      await end(app);
    });
  }

  test(`a double tap ${gap} ms apart on a low table marks nobody, 360 x 740`, async () => {
    const app = await open({ size: NARROW });
    const { page } = app;
    await still(page);
    const before = (await saved(page)).res;
    const touch = await fingers(page);
    const at = await middle(page, 'Q6');
    await freeze(page);
    await touch.tap(at);
    await page.clock.runFor(gap);
    // The sheet is up, with "Arrivato" under the finger.
    assert.ok(await button(sheet(page), 'Arrivato').isVisible());
    await touch.tap(at);
    await page.clock.runFor(700);
    assert.deepEqual((await saved(page)).res, before);
    await end(app);
  });
}

test('who is late is all the capsule says, and a touch leads to the table', async () => {
  const app = await open();
  const { page } = app;
  const rooms = live(page).getByRole('group', { name: 'Sale', exact: true });
  await rooms.getByRole('button', { name: /^Saletta/ }).click();
  // The view glides there: on a busy computer it may start late.
  const inSight = (wanted) =>
    page.waitForFunction((yes) => {
      const box = document.querySelector('#section-live .plan [data-table="R5"] .top').getBoundingClientRect();
      return (box.left >= 0 && box.right <= 412) === yes;
    }, wanted);
  await inSight(false);
  await live(page)
    .getByRole('button', { name: /R5: in ritardo/ })
    .click();
  await inSight(true);
  assert.equal(await live(page).locator('.plan .alarm').count(), 0, 'no problem of space');
  await end(app);
});

test('with no reservations the list says so', async () => {
  const state = await timedState(browser);
  state.res = [];
  state.tables = [];
  const app = await open({ state });
  await openList(app.page);
  assert.ok(await live(app.page).getByText('Nessuna prenotazione', { exact: true }).isVisible());
  await end(app);
});

test('pressed with the keys, the focus stays at that place of the list', async () => {
  const app = await open();
  const { page } = app;
  await openList(page);
  await settle(page);
  await row(page, 'Giordano').getByRole('button').focus();
  await page.keyboard.press('Enter');
  await row(page, 'Marino').locator('button:focus').waitFor();
  await end(app);
});

for (const [name, size, large] of [
  ['a tablet', TABLET, false],
  ['a small tablet with large text', { viewport: { width: 960, height: 600 }, device: TABLET.device }, true],
  ['a narrow phone with large text', NARROW, true],
]) {
  test(`the rows keep name and times whole, ${name}`, async () => {
    const app = await open({ size });
    const { page } = app;
    if (large) await page.addStyleTag({ content: 'html { font-size: 130% }' });
    await openList(page);
    const bad = await live(page)
      .locator('.live-groups .booking-row')
      .evaluateAll((rows) =>
        rows.flatMap((row) => {
          const b = row.querySelector('b');
          const small = row.querySelector('small');
          const lines = small.getBoundingClientRect().height / parseFloat(getComputedStyle(small).lineHeight);
          // Beside the round arrow of a tablet the line takes two, broken between who and when.
          const cut = row.querySelector('.sign')
            ? [...small.querySelectorAll('span')].some(
                (s) =>
                  s.getClientRects().length > 1 || s.getBoundingClientRect().right > row.getBoundingClientRect().right,
              )
            : lines > 1.5;
          return b.scrollWidth > b.clientWidth || cut ? [b.textContent] : [];
        }),
      );
    assert.deepEqual(bad, []);
    // The letters of the buttons of the whole app.
    const font = await live(page)
      .locator('.live-groups button')
      .first()
      .evaluate(
        (e) =>
          parseFloat(getComputedStyle(e).fontSize) / parseFloat(getComputedStyle(document.documentElement).fontSize),
      );
    assert.equal(font, 1);
    await end(app);
  });
}

test('the date, the dot and the views stay whole, 360 x 740 with large text', async () => {
  const app = await open({ size: NARROW });
  const { page } = app;
  await page.addStyleTag({ content: 'html { font-size: 130% }' });
  const name = await live(page)
    .locator('.evening-name b')
    .evaluate((e) => e.scrollWidth - e.clientWidth);
  assert.equal(name, 0);
  const capsule = await live(page).locator('.name-capsule').boundingBox();
  const dot = await live(page).locator('.problem-dot').boundingBox();
  const views = await live(page).getByRole('radiogroup').boundingBox();
  assert.ok(capsule.x + capsule.width <= dot.x && dot.x + dot.width <= views.x && views.x + views.width <= 360);
  const cut = await live(page)
    .getByRole('radio')
    .evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent));
  assert.deepEqual(cut, []);
  await end(app);
});

const sheetButtons = (page) =>
  sheet(page)
    .getByRole('button')
    .evaluateAll((all) => all.map((b) => b.getAttribute('aria-label') ?? b.innerText.trim()));

for (const [name, size] of [
  ['a phone', PHONE],
  ['a tablet', TABLET],
]) {
  test(`"Non ancora arrivato" gives the evening back as before the mark, later too, ${name}`, async () => {
    const app = await open({ size });
    const { page } = app;
    const marks = async () => (await saved(page)).res.map(({ n, arr, left, sentBy }) => ({ n, arr, left, sentBy }));
    const before = await marks();
    // Gallo sit down where Colombo still are.
    await mark(page, 'Gallo', 'Arrivato');
    assert.equal((await group(page, 'Colombo')).left, 1270);
    // Another press in between, so that it is not the last step.
    await mark(page, 'Giordano', 'Arrivato');
    assert.equal(await row(page, 'Gallo').getByRole('button').count(), 1, 'not in the list');
    // Later, and after a reload, as on another device that has only the saved evening.
    await page.clock.fastForward('15:00');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await idle(page);
    const table5 = live(page).locator('.plan [data-table="R5"]');
    await table5.focus();
    await page.keyboard.press('Enter');
    assert.deepEqual(await sheetButtons(page), ['Chiudi', 'Andato via', 'Non ancora arrivato']);
    const back = button(sheet(page), 'Non ancora arrivato');
    assert.equal(await back.getAttribute('class'), 'second');
    await settle(page);
    await back.click();
    const after = await marks();
    for (const n of ['Gallo', 'Colombo']) {
      assert.deepEqual(
        after.find((r) => r.n === n),
        before.find((r) => r.n === n),
        n,
      );
    }
    assert.equal((await group(page, 'Giordano')).arr, 1270);
    // One step of "Annulla".
    await button(sheet(page), 'Chiudi').click();
    await tab(page, 'Pianta').click();
    await button(page, 'Annulla').click();
    assert.equal((await group(page, 'Colombo')).left, 1270);
    assert.equal((await group(page, 'Colombo')).sentBy, (await group(page, 'Gallo')).id);
    await end(app);
  });
}

test('a second press while the phone is stuck is still the second of two', async () => {
  // Only the date is another one: page.clock would give the presses the time they are handled at.
  const { page, context, errors } = await openApp(browser, {
    ...PHONE,
    live: true,
    init: [
      ([state, now]) => {
        localStorage.setItem('simSale2', state);
        const Real = Date;
        const ahead = now - Real.now();
        window.Date = class extends Real {
          constructor(...given) {
            super(...(given.length ? given : [Real.now() + ahead]));
          }
          static now() {
            return Real.now() + ahead;
          }
        };
      },
      [JSON.stringify(await timedState(browser)), new Date(NOW).getTime()],
    ],
  });
  await table(page, 'Q7').focus();
  await page.keyboard.press('Enter');
  const box = await button(sheet(page), 'Arrivato').boundingBox();
  await page.waitForTimeout(700);
  // Once the first press is drawn, with "Andato via" under the finger, the page stops.
  await page.evaluate(() => {
    window.pressed = [];
    addEventListener('pointerup', (e) => window.pressed.push(e.timeStamp), true);
    const watch = new MutationObserver(() => {
      if (!document.querySelector('[role=dialog]')?.textContent.includes('Non ancora arrivato')) return;
      watch.disconnect();
      setTimeout(() => {
        const from = performance.now();
        while (performance.now() - from < 900);
      }, 100);
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  const cdp = await context.newCDPSession(page);
  const press = (type) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchStart' ? [{ x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 }] : [],
    });
  const first = [press('touchStart'), press('touchEnd')];
  await new Promise((done) => setTimeout(done, 250));
  await Promise.all([...first, press('touchStart'), press('touchEnd')]);
  await page.waitForFunction(() => window.pressed.length === 2);
  await page.waitForTimeout(300);
  const [one, two] = await page.evaluate(() => window.pressed);
  // Under 500 ms apart for the finger; a computer that made it more has tried nothing.
  const { arr, left } = await group(page, 'Giordano');
  if (two - one < 480) assert.deepEqual([arr, left], [1270, undefined], `${two - one}`);
  assert.ok(two - one < 480 || process.env.CI, `the presses were ${two - one} ms apart: nothing was tried`);
  assert.deepEqual(errors, []);
  await context.close();
});

test('two presses on "Arrivato" do not take it back with the second', async () => {
  const app = await open();
  const { page } = app;
  await freeze(page);
  await tap(page, 'Q7');
  await page.clock.runFor(600);
  const box = await button(sheet(page), 'Arrivato').boundingBox();
  const touch = await fingers(page);
  // Where "Non ancora arrivato" will be, under "Andato via".
  await touch.tap({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  await page.clock.runFor(100);
  await button(sheet(page), 'Non ancora arrivato').click();
  await page.clock.runFor(100);
  assert.equal((await group(page, 'Giordano')).arr, 1270);
  await end(app);
});

/** Bruno, of R3, due at the time given: it is 21:10. */
const bruno = async (t) => {
  const state = await timedState(browser);
  state.res.find((r) => r.n === 'Bruno').t = t;
  return open({ state });
};

test('a group due within the hour has its sheet at its free table, and "Arrivato" in the list', async () => {
  const app = await bruno('22:10');
  const { page } = app;
  await tap(page, 'R3');
  assert.equal(await sheet(page).locator('h2').textContent(), 'Bruno');
  assert.equal(await sheet(page).locator('.panel-title p').textContent(), '6 persone alle 22:10');
  assert.deepEqual(await sheetButtons(page), ['Chiudi', 'Arrivato']);
  await settle(page);
  await button(sheet(page), 'Arrivato').click();
  assert.equal((await group(page, 'Bruno')).arr, 1270);
  await settle(page);
  await button(sheet(page), 'Non ancora arrivato').click();
  await button(sheet(page), 'Chiudi').click();
  await openList(page);
  assert.equal(await row(page, 'Bruno').getByRole('button').textContent(), 'Arrivato');
  await end(app);
});

test('more than an hour before, the table is free, says who comes next and marks nobody', async () => {
  const app = await bruno('22:11');
  const { page } = app;
  await tap(page, 'R3');
  assert.equal(await sheet(page).locator('h2').textContent(), 'Tavolo libero');
  assert.equal(await sheet(page).locator('.panel-title p').textContent(), 'Bruno, 6 persone alle 22:11');
  assert.deepEqual(await sheetButtons(page), ['Chiudi']);
  await button(sheet(page), 'Chiudi').click();
  await openList(page);
  assert.equal(await row(page, 'Bruno').getByRole('button').count(), 0);
  // The hour begins: the list and the sheet take it up by themselves.
  await page.clock.fastForward('01:00');
  await row(page, 'Bruno').getByRole('button', { name: 'Arrivato' }).waitFor();
  await end(app);
});

test('"Disponi i tavoli" in an evening begun with nobody at a table seats all, and Live has its buttons', async () => {
  const state = await timedState(browser);
  state.tables = [];
  state.sim.stock = 81;
  state.res = ['Riva', 'Ferri', 'Giordano'].map((n) => ({ ...state.res.find((r) => r.n === n), arr: undefined }));
  const app = await openTimed(browser, { ...PHONE, state, now: '2026-12-24T20:15:00+01:00' });
  const { page } = app;
  await button(page, 'Disponi i tavoli').click();
  await page.waitForFunction(() => {
    const { tables, res } = JSON.parse(localStorage.getItem('simSale2'));
    return res.every((r) => tables.some((t) => t.p === r.id));
  });
  await openList(page);
  // Those due by now sit by the clock, the one still to come is waited for.
  for (const name of ['Riva', 'Ferri']) await row(page, name).getByRole('button', { name: 'Andato via' }).waitFor();
  await row(page, 'Giordano').getByRole('button', { name: 'Arrivato', exact: true }).waitFor();
  await end(app);
});

test('with nobody late the dot is green, and only a sign', async () => {
  const state = await timedState(browser);
  state.res.find((r) => r.n === 'Colombo').left = 1250;
  const app = await open({ state });
  const dot = live(app.page).locator('.problem-dot');
  assert.equal(await dot.textContent(), '');
  assert.equal(
    await dot.evaluate((e) => [e.tagName, e.ariaHidden, e.classList.contains('bad')].join()),
    'SPAN,true,false',
  );
  await end(app);
});

test('on a tablet the rows of the list have an arrow alone, round, beside the text', async () => {
  for (const size of [TABLET, { viewport: { width: 960, height: 600 }, device: TABLET.device }]) {
    const app = await open({ size });
    const { page } = app;
    for (const [name, label, icon] of [
      ['Gallo', 'Arrivato, Gallo', 'log-in'],
      ['Riva', 'Andato via, Riva', 'log-out'],
    ]) {
      const sign = row(page, name).getByRole('button', { name: label, exact: true });
      assert.equal((await sign.textContent()).trim(), '');
      assert.equal(await sign.locator('.lucide-' + icon).count(), 1);
      const box = await sign.boundingBox();
      assert.deepEqual([box.width, box.height], [44, 44], name);
      const line = await row(page, name).locator('.booking-row').boundingBox();
      assert.ok(line.height <= 62, `${name}: a row of ${line.height}`);
    }
    await settle(page);
    await row(page, 'Riva').getByRole('button', { name: 'Andato via, Riva' }).click();
    assert.notEqual((await group(page, 'Riva')).left, undefined);
    await end(app);
  }
});

test('without groups the list says so in the middle of the free room', async () => {
  const app = await open({ state: { ...(await timedState(browser)), res: [], tables: [] } });
  const { page } = app;
  await openList(page);
  const words = await live(page).getByText('Nessuna prenotazione').boundingBox();
  assert.ok(Math.abs(words.y + words.height / 2 - PHONE.viewport.height / 2) < 60, `${words.y}`);
  await end(app);
});

test('with large text the time and the seated stay on one line, beside the selector', async () => {
  const app = await open({ size: NARROW });
  const { page } = app;
  await page.addStyleTag({ content: 'html { font-size: 130% }' });
  await openList(page);
  const line = await live(page).locator('.bookings-title p').boundingBox();
  const views = await live(page).getByRole('radiogroup').boundingBox();
  assert.ok(line.height < 30, `${line.height}`);
  assert.ok(views.x >= line.x + line.width && views.x + views.width <= 360, `${views.x}`);
  await end(app);
});
