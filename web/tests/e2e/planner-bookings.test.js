// Prenotazioni with the engine: the answer while a booking is written, what
// saving does, "Arrivato" and "Andato via", and the change that moves others.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ROOMS } from '../../src/plan/rooms.js';
import browserHelpers from '../browser.cjs';
import { moving } from './serata.kit.mjs';
import timed from './timed.cjs';

const { launch, openApp } = browserHelpers;
const { PHONE, TABLET, NOW, timedState } = timed;

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const panel = (page) => page.getByRole('dialog');
const list = (page) => page.getByRole('tabpanel', { name: 'Prenotazioni', exact: true });
const row = (page, name) =>
  list(page)
    .getByRole('listitem')
    .getByRole('button')
    .filter({ has: page.getByText(name, { exact: true }) });
const booking = (id, n, t, p, o) => ({ id, n, t, p, d: 120, r: '', sh: 'A', ...o });
const table = (x, k, p) => ({ id: 'T' + x, x, y: 200, k, h: [1, 1], p });
const close = (page) => button(panel(page), 'Chiudi').click();
const tablesOf = async (page, id) => (await state(page)).tables.filter((t) => t.p === id).length;
const waitTables = (page, id) =>
  page.waitForFunction((id) => JSON.parse(localStorage.getItem('simSale2')).tables.some((t) => t.p === id), id);

/** The app on Prenotazioni with the sample state changed by `change`. */
async function open(change, { size = PHONE, now } = {}) {
  const sample = await timedState(browser);
  const saved = JSON.stringify(change(sample) ?? sample);
  const app = await openApp(browser, {
    ...size,
    init: [(s) => localStorage.getItem('simSale2') || localStorage.setItem('simSale2', s), saved],
    routes: now && ((page) => page.clock.install({ time: new Date(now) })),
  });
  await app.page.getByRole('tab', { name: 'Prenotazioni', exact: true }).click();
  return app;
}
const finish = async ({ context, errors }) => {
  assert.deepEqual(errors, []);
  await context.close();
};

/** An evening without date: its sample settings with only these tables and groups. */
const small = (tables, res, more) => (s) => {
  delete s.sim.date;
  return { ...s, tables, res, nid: 9, sim: { ...s.sim, ...more?.sim }, ...(more?.zones && { zones: more.zones }) };
};

test('a full time offers the near ones, and leaving the booking gives it its table', async () => {
  const app = await open(
    small([], [booking(1, 'Rossi', '19:30', 4, { d: 60 }), booking(2, 'Bianchi', '19:30', 4)], { sim: { stock: 1 } }),
  );
  const { page } = app;
  await row(page, 'Rossi').click();
  await button(panel(page), 'Una persona in meno').click();
  await panel(page).getByText("C'è posto alle 19:30").waitFor();
  await close(page);
  await waitTables(page, 1);

  await row(page, 'Bianchi').click();
  await panel(page).getByText('Alle 19:30 è tutto pieno').waitFor();
  await row(page, 'Bianchi').getByText('senza tavolo').waitFor();
  await button(panel(page), '20:50').click();
  await panel(page).getByText("C'è posto alle 20:50").waitFor();
  assert.equal(await tablesOf(page, 2), 0);
  await close(page);
  await waitTables(page, 2);
  assert.equal(await tablesOf(page, 1), 1);
  await finish(app);
});

test('far times are offered beside the wall table, and it says when there are none', async () => {
  // Everything is kept free but a band under the top wall of the Quadrata; the table below was put by hand.
  const zones = ROOMS.map((R, i) => (i === 2 ? [R.x, R.y + 160, R.w, R.h - 160] : [R.x, R.y, R.w, R.h]));
  const evening = (stock, d) =>
    small(
      [{ id: 'T1', x: 1600, y: 800, k: 2, h: [0, 0], p: 1 }],
      [booking(1, 'Rossi', '19:30', 4, { d }), booking(2, 'Bianchi', '20:00', 3)],
      { sim: { stock, last: '22:30' }, zones },
    );
  for (const size of [PHONE, TABLET]) {
    const app = await open(evening(4, 150), { size });
    const { page } = app;
    await row(page, 'Bianchi').click();
    await button(panel(page), 'Una persona in più').click();
    await panel(page).getByText('solo con un lato contro il muro').waitFor();
    // More than 90 minutes after the time asked.
    await button(panel(page), '22:20').waitFor();
    await button(panel(page), 'Usa il tavolo al muro').waitFor();
    await finish(app);
  }
  const app = await open(evening(2, 600));
  await row(app.page, 'Bianchi').click();
  await button(panel(app.page), 'Una persona in più').click();
  await panel(app.page).getByText("In tutta la serata non c'è un'altra ora libera.").waitFor();
  await finish(app);
});

test('without the number of tables nothing is said of the place, and the booking is kept', async () => {
  const app = await open(small([], [booking(1, 'Rossi', '19:30', 4)]));
  const { page } = app;
  await row(page, 'Rossi').click();
  await button(panel(page), 'Una persona in più').click();
  // Nothing is asked and nothing is said.
  await page.waitForTimeout(400);
  assert.equal(await panel(page).locator('.table-answer').count(), 0);
  await close(page);
  assert.equal((await state(page)).res[0].p, 5);
  await finish(app);
});

test('the table against the wall is taken only with its button', async () => {
  // Everything is kept free but a band under the top wall of the Quadrata.
  const zones = ROOMS.map((R, i) => (i === 2 ? [R.x, R.y + 160, R.w, R.h - 160] : [R.x, R.y, R.w, R.h]));
  const app = await open(small([], [booking(1, 'Rossi', '20:30', 4)], { sim: { stock: 4 }, zones }));
  const { page } = app;
  await row(page, 'Rossi').click();
  await button(panel(page), 'Durata più lunga').click();
  await panel(page).getByText('solo con un lato contro il muro').waitFor();
  assert.equal(await tablesOf(page, 1), 0);
  await button(panel(page), 'Usa il tavolo al muro').click();
  await waitTables(page, 1);
  await finish(app);
});

test('a change that moves another group is confirmed first', async () => {
  const app = await open(
    small([table(150, 2, 1), table(600, 1, 2)], [booking(1, 'Verdi', '20:00', 2), booking(2, 'Bassi', '20:00', 2)], {
      sim: { stock: 3 },
    }),
  );
  const { page } = app;
  await row(page, 'Bassi').click();
  for (let i = 0; i < 4; i++) await button(panel(page), 'Una persona in più').click();
  await button(panel(page), 'Vedi chi cambia tavolo').click();
  await panel(page).getByText('Cambiano tavolo 2 gruppi').waitFor();
  const before = (await state(page)).tables;
  assert.equal(before.find((t) => t.p === 1).x, 150);
  await button(panel(page), 'Cambia tavolo').click();
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem('simSale2')).tables.find((t) => t.p === 1)?.x === 600,
  );
  assert.equal(await tablesOf(page, 1), 1);
  await finish(app);
});

test('on a tablet who changes table has the X of the booking, which leaves everything as it is', async () => {
  const app = await open(
    small([table(150, 2, 1), table(600, 1, 2)], [booking(1, 'Verdi', '20:00', 2), booking(2, 'Bassi', '20:00', 2)], {
      sim: { stock: 3 },
    }),
    { size: TABLET },
  );
  const { page } = app;
  const cross = () =>
    button(panel(page), 'Chiudi').evaluate((x) => {
      const { left, width, height } = x.getBoundingClientRect();
      const { backgroundColor, borderRadius } = getComputedStyle(x);
      const title = x.parentElement.querySelector('.panel-title').getBoundingClientRect();
      return { look: { left, width, height, backgroundColor, borderRadius }, clear: title.right <= left };
    });
  await row(page, 'Bassi').click();
  for (let i = 0; i < 4; i++) await button(panel(page), 'Una persona in più').click();
  await button(panel(page), 'Vedi chi cambia tavolo').waitFor();
  const { tables } = await state(page);
  const brother = await cross();
  await button(panel(page), 'Vedi chi cambia tavolo').click();
  await panel(page).getByText('Cambiano tavolo 2 gruppi').waitFor();
  // The back key closes it first, and leaves its booking open.
  assert.equal(await page.evaluate(() => window.appBack()), true);
  await panel(page).getByText('Cambiano tavolo 2 gruppi').waitFor({ state: 'detached' });
  assert.equal(await panel(page).count(), 1);
  await button(panel(page), 'Vedi chi cambia tavolo').click();
  await panel(page).getByText('Cambiano tavolo 2 gruppi').waitFor();
  assert.deepEqual(await cross(), { ...brother, clear: true });
  // On two lines, the number stays with its word.
  assert.equal(
    await panel(page)
      .getByText('2 gruppi', { exact: true })
      .evaluate((e) => e.getClientRects().length),
    1,
  );
  await close(page);
  await button(panel(page), 'Vedi chi cambia tavolo').waitFor();
  assert.deepEqual((await state(page)).tables, tables);
  await finish(app);
});

for (const size of [PHONE, TABLET]) {
  test(`the lists of two lines write name and line under it alike, ${size.viewport.width} px`, async () => {
    const look = (line) =>
      line.evaluate((e) => {
        const small = e.querySelector('small');
        const name = e.querySelector('b') ?? small.previousElementSibling ?? e;
        return [name, small].map((x) => [getComputedStyle(x).fontSize, getComputedStyle(x).fontWeight]);
      });
    const change = await open(
      small([table(150, 2, 1), table(600, 1, 2)], [booking(1, 'Verdi', '20:00', 2), booking(2, 'Bassi', '20:00', 2)], {
        sim: { stock: 3 },
      }),
      { size },
    );
    await row(change.page, 'Bassi').click();
    for (let i = 0; i < 4; i++) await button(panel(change.page), 'Una persona in più').click();
    await button(change.page, 'Vedi chi cambia tavolo').click();
    const who = await look(change.page.locator('.who-name').first());
    await finish(change);

    const scen = { '23/12': { tables: [], res: [], zones: [], date: '2026-12-23', savedAt: Date.parse(NOW) } };
    const app = await open((s) => ({ ...moving(s), scen }), { size, now: NOW });
    const { page } = app;
    const tab = (name) => page.getByRole('tab', { name, exact: true }).click();
    const found = await look(row(page, 'Rossi').locator('.booking-text'));
    assert.deepEqual(found[1], ['13px', '500']);
    assert.deepEqual(who, found, 'who changes table');
    await tab('Altro');
    await page.getByRole('button', { name: /^Serate salvate/ }).click();
    assert.deepEqual(await look(page.locator('.evening-row .row-text').first()), found, 'the saved evenings');
    await tab('Serata');
    await page.getByRole('radio', { name: 'Spostamenti', exact: true }).click();
    assert.deepEqual(await look(page.locator('.move-what').first()), found, 'the moves');
    await tab('Pianta');
    await page.locator('[data-table]').first().press('Enter');
    await button(page, 'Gruppo').click();
    const groups = page.locator('.panel .row-text', { has: page.locator('small') });
    assert.equal(await groups.count(), 3);
    assert.deepEqual(await look(groups.first()), found, 'the groups for a table');
    await finish(app);
  });

  test(`arrival and departure with one touch, ${size.viewport.width} px`, async () => {
    const app = await open(() => undefined, { size, now: NOW });
    const { page } = app;
    for (const [name, note] of [
      ['Riva', 'seduto, fino alle 21:30'],
      ['Giordano', 'atteso alle 21:00'],
      ['Colombo', 'doveva liberare alle 20:45'],
      ['Marino', 'fino alle 23:40'],
    ]) {
      assert.match(await row(page, name).textContent(), new RegExp(note));
    }
    await row(page, 'Giordano').click();
    await button(panel(page), 'Arrivato').click();
    assert.equal((await state(page)).res.find((r) => r.id === 3).arr, 1270);
    await button(panel(page), 'Andato via').waitFor();

    await row(page, 'Colombo').click();
    await panel(page).getByText('Doveva liberare alle 20:45').waitFor();
    await panel(page).getByText('Qui alle 21:50 arriva Gallo, in 5.').waitFor();
    // Gallo comes while Colombo are still there: they have gone by now.
    await row(page, 'Gallo').click();
    await button(panel(page), 'Arrivato').click();
    const res = (await state(page)).res;
    assert.equal(res.find((r) => r.id === 17).left, 1270);
    assert.equal(res.find((r) => r.id === 19).arr, 1270);
    assert.match(await row(page, 'Colombo').textContent(), /andato via alle 21:10/);

    // One "Annulla" takes both back.
    await close(page);
    await page.getByRole('tab', { name: 'Pianta', exact: true }).click();
    await button(page, 'Annulla').click();
    const confirm = page.locator('dialog.confirm');
    if (await confirm.count()) await confirm.locator('button[value=yes]').click();
    const after = (await state(page)).res;
    assert.equal(after.find((r) => r.id === 17).left, undefined);
    assert.equal(after.find((r) => r.id === 19).arr, undefined);
    assert.equal(after.find((r) => r.id === 3).arr, 1270);
    await finish(app);
  });
}

for (const colorScheme of ['light', 'dark']) {
  test(`a late group is as red in the list as on the plan, ${colorScheme}`, async () => {
    const app = await open(() => undefined, { size: { ...PHONE, device: { ...PHONE.device, colorScheme } }, now: NOW });
    const { page } = app;
    const mark = (name) => row(page, name).locator('.booking-mark');
    const paint = (locator, property) => locator.evaluate((e, p) => getComputedStyle(e)[p], property);
    const onPlan = page.getByRole('tabpanel', { name: 'Pianta', includeHidden: true });
    const red = await paint(onPlan.locator('[data-table="R5"] .top'), 'fill');
    assert.equal(await paint(mark('Colombo'), 'backgroundColor'), red);
    // Ricci is in the same room, on time.
    const room = await paint(mark('Ricci'), 'backgroundColor');
    assert.notEqual(room, red);
    const note = (name) => paint(row(page, name).locator('small'), 'color');
    const plain = await note('Ricci');
    const late = await note('Colombo');
    assert.notEqual(late, plain);

    // As the sentence in its card. Once gone, it is like the others.
    await row(page, 'Colombo').click();
    assert.equal(await paint(panel(page).getByText('Doveva liberare alle 20:45'), 'color'), late);
    const badge = () => paint(panel(page).locator('.badge'), 'backgroundColor');
    assert.equal(await badge(), red);
    await button(panel(page), 'Andato via').click();
    assert.equal(await badge(), room);
    await close(page);
    assert.equal(await paint(mark('Colombo'), 'backgroundColor'), room);
    assert.equal(await note('Colombo'), plain);
    await finish(app);
  });
}

/** How light a control, its text and the ground around it are, once painted one over the other. */
const lights = (locator) =>
  locator.evaluate((e) => {
    const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const over = (color) => {
      paint.fillStyle = color;
      paint.fillRect(0, 0, 1, 1);
      const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map((v) =>
        v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const around = [];
    for (let p = e.parentElement; p; p = p.parentElement) around.unshift(getComputedStyle(p).backgroundColor);
    const ground = around.map(over).at(-1);
    const { backgroundColor, color } = getComputedStyle(e);
    return { ground, own: over(backgroundColor), text: over(color) };
  });

for (const colorScheme of ['light', 'dark']) {
  test(`a free time stands out from its box, lighter than it, ${colorScheme}`, async () => {
    // The table put by hand takes one of the two there are.
    const app = await open(
      small(
        [{ id: 'T1', x: 1600, y: 800, k: 2, h: [0, 0], p: 1 }],
        [booking(1, 'Rossi', '19:30', 4, { d: 75 }), booking(2, 'Bianchi', '19:30', 4)],
        { sim: { stock: 2 } },
      ),
      { size: { ...PHONE, device: { ...PHONE.device, colorScheme } } },
    );
    const { page } = app;
    await row(page, 'Bianchi').click();
    const time = button(panel(page), '21:05');
    await time.waitFor();
    const { ground, own, text } = await lights(time);
    assert.ok(own > ground, `${own} on ${ground}`);
    const [hi, lo] = [own, text].sort((a, b) => b - a);
    assert.ok((hi + 0.05) / (lo + 0.05) >= 4.5, `text ${text} on ${own}`);
    await finish(app);
  });
}
