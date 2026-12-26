// Altro: saved evenings, minimum spaces and room sizes.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import { moving } from './serata.kit.mjs';
import timed from './timed.cjs';

const { APP, fingers, launch, openApp, openCard: openTable } = browserHelpers;

const PHONE = { viewport: { width: 412, height: 892 }, device: { hasTouch: true, isMobile: true } };
const TABLET = { viewport: { width: 1280, height: 800 }, device: { hasTouch: true, isMobile: true } };

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const at = (x, y, o) => ({ x, y, k: 2, h: [1, 1], p: null, ...o });
/** A state written once, so that a reload keeps what the page saved. */
const saved = (state) => ({
  init: [(s) => localStorage.getItem('simSale2') ?? localStorage.setItem('simSale2', s), JSON.stringify(state)],
});
const evening = (savedAt, tables = []) => ({ tables, res: [], zones: [], savedAt });
const withEvenings = (names, extra) =>
  saved({
    tables: [at(1600, 800)],
    res: [],
    scen: Object.fromEntries(names.map((n, i) => [n, evening(Date.parse('2026-12-21T11:15+01:00') - i * 60000)])),
    ...extra,
  });

const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
const tab = (page, name) => page.getByRole('tab', { name, exact: true });
const more = (page) => page.getByRole('tabpanel', { name: 'Altro', exact: true });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const heading = (page, name) => page.getByRole('heading', { name, exact: true });
const dialog = (page) => page.getByRole('dialog');
/** The card of the open evening, with its own "Salva". */
const saveForm = (page) => page.getByRole('form', { name: 'Serata aperta' });
const nameField = (page) => saveForm(page).getByRole('textbox', { name: 'Nome' });
const rowOf = (page, name) => page.getByRole('listitem').filter({ has: page.getByText(name, { exact: true }) });
const capsule = (page, name) => page.getByRole('tabpanel', { name: 'Pianta' }).getByText(name, { exact: true });

/** Opens the card from the line of the open evening, on phone and tablet. */
async function openCard(page) {
  const line = more(page).locator('.open-edit');
  if (!(await line.isVisible())) await button(page, 'Indietro').click();
  await line.click();
}

/** "Salva" of the card, under the name when there is one. */
async function saveAs(page, name) {
  if (!(await saveForm(page).count())) await openCard(page);
  if (name !== undefined) await nameField(page).fill(name);
  await button(saveForm(page), 'Salva').click();
}

async function openMore(browser, options, pageName) {
  const app = await openApp(browser, options);
  await tab(app.page, 'Altro').click();
  if (pageName) await more(app.page).getByRole('button', { name: pageName }).click();
  return app;
}

test('the list, a page, and the back button', async () => {
  const { page, context, errors } = await openMore(browser, PHONE);
  await heading(page, 'Altro').waitFor();
  for (const name of ['Serata aperta', 'Regole e dati']) assert.ok(await heading(page, name).isVisible(), name);
  assert.ok(await heading(page, 'Modifica insieme').isVisible());
  assert.equal(await heading(page, 'Aggiornamenti').count(), 0, 'nothing to show without a server');
  await more(page)
    .getByRole('button', { name: /^Spazi minimi/ })
    .click();
  await heading(page, 'Spazi minimi').waitFor();
  assert.equal(await heading(page, 'Altro').count(), 0);
  assert.equal(await page.evaluate(() => window.appBack()), true);
  await heading(page, 'Altro').waitFor();
  assert.equal(await tab(page, 'Altro').getAttribute('aria-selected'), 'true');
  assert.equal(await page.evaluate(() => window.appBack()), true);
  assert.equal(await tab(page, 'Live').getAttribute('aria-selected'), 'true');
  await tab(page, 'Altro').click();
  await more(page)
    .getByRole('button', { name: /^Serate salvate/ })
    .click();
  await button(page, 'Indietro').click();
  await heading(page, 'Altro').waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('every row that opens a page has the arrow of Altro', async () => {
  const state = moving(await timed.timedState(browser));
  state.scen = { 'Capodanno 31/12': evening(Date.parse('2026-12-21T11:15+01:00')) };
  /** The last icon of a row, its look and its distance from the edge of the box around the row. */
  const arrow = (row) =>
    row.evaluate((e) => {
      const svg = [...e.querySelectorAll('.icon svg')].pop();
      if (!svg) return null;
      const { right, width, height, y } = svg.getBoundingClientRect();
      const line = e.getBoundingClientRect();
      return {
        drawing: svg.innerHTML,
        color: getComputedStyle(svg).stroke,
        size: [width, height],
        edge: Math.round(e.closest('.card, .summary-card, .move').getBoundingClientRect().right - right),
        middle: Math.abs(y + height / 2 - line.y - line.height / 2) < 1,
      };
    });
  for (const [options, scheme] of [
    [PHONE, 'light'],
    [TABLET, 'dark'],
  ]) {
    const device = { ...options.device, colorScheme: scheme };
    const { page, context, errors } = await timed.openTimed(browser, { state, ...options, device });
    const shown = page.locator('[role="tabpanel"]:not([hidden])');
    const rows = {};
    const see = async (name, row) => (rows[name] = await arrow(row));
    await tab(page, 'Altro').click();
    const model = await arrow(more(page).locator('[data-page="spaces"] .row'));
    assert.equal(model.edge, 14);
    // It leads where the row under it does, and has its own button: no arrow.
    assert.equal(await more(page).locator('.link.action .row .icon').count(), 1);
    await see('serate salvate', more(page).locator('[data-page="evenings"] .row'));
    await see('collegamento', more(page).locator('[data-page="shared"] .row'));
    await more(page).locator('[data-page="evenings"] .row').click();
    await see('una serata', more(page).locator('.evening-row').first());
    await tab(page, 'Serata').click();
    await shown.getByRole('radio', { name: 'Riepilogo' }).click();
    await see('tabella', button(shown, 'Tabella ogni 30 minuti'));
    await shown.getByRole('radio', { name: 'Spostamenti' }).click();
    await see('spostamento', shown.locator('button.move-line').first());
    await tab(page, 'Pianta').click();
    if (options === PHONE) await button(page, 'Opzioni per disporre').click();
    await see('ordine', page.getByRole('button', { name: /^Riempi in ordine/ }));
    for (const [name, found] of Object.entries(rows)) assert.deepEqual(found, model, `${name}, ${scheme}`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('save, open and delete an evening on this device', async () => {
  const { page, context, errors } = await openMore(browser, {}, /^Serate salvate/);
  assert.ok(await page.getByText('Nessuna serata salvata').isVisible());
  await openCard(page);
  assert.equal(await nameField(page).inputValue(), '31/12');

  await saveAs(page, '   ');
  assert.deepEqual(Object.keys((await state(page)).scen), []);

  await saveAs(page, 'Capodanno <b>&');
  await rowOf(page, 'Capodanno <b>&').getByText('aperta').waitFor();
  assert.ok(
    await rowOf(page, 'Capodanno <b>&')
      .getByText(/^salvata oggi alle \d\d:\d\d$/)
      .isVisible(),
  );
  assert.equal((await state(page)).name, 'Capodanno <b>&');
  assert.equal((await state(page)).scen['Capodanno <b>&'].tables.length, 17);
  await tab(page, 'Pianta').click();
  assert.ok(await capsule(page, 'Capodanno <b>&').isVisible());
  await page.reload();
  await tab(page, 'Pianta').click();
  assert.ok(await capsule(page, 'Capodanno <b>&').isVisible());
  assert.deepEqual(errors, []);
  await context.close();
});

test('opening an evening brings its tables, and can be undone', async () => {
  const scen = {
    Vigilia: { ...evening(Date.parse('2026-12-20T18:40+01:00'), [at(700, 700), at(1600, 800)]), doors: true },
  };
  const { page, context, errors } = await openApp(browser, saved({ tables: [at(1600, 800)], res: [], scen }));
  // Touch the only table, so that opening has something to let go of.
  await openTable(page.locator('[data-table]'));
  await dialog(page).waitFor();
  await tab(page, 'Altro').click();
  await more(page)
    .getByRole('button', { name: /^Serate salvate/ })
    .click();
  await rowOf(page, 'Vigilia').getByText('salvata il 20/12 alle 18:40').waitFor();
  await button(rowOf(page, 'Vigilia'), 'Apri').click();
  await button(dialog(page), 'Apri').click();
  await rowOf(page, 'Vigilia').getByText('aperta').waitFor();
  assert.equal((await state(page)).tables.length, 2);
  assert.equal((await state(page)).p.doors, true);
  await tab(page, 'Pianta').click();
  assert.ok(await capsule(page, 'Vigilia').isVisible());
  assert.equal(await dialog(page).count(), 0);
  await button(page, 'Annulla').click();
  assert.equal((await state(page)).tables.length, 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('saving over another evening asks first, over the open one does not', async () => {
  const { page, context, errors } = await openMore(browser, withEvenings(['26/12']), /^Serate salvate/);
  await saveAs(page, '26/12');
  await dialog(page).waitFor();
  await button(dialog(page), 'Annulla').click();
  assert.equal((await state(page)).scen['26/12'].tables.length, 0);
  assert.equal((await state(page)).name, '31/12');
  await button(saveForm(page), 'Salva').click();
  await button(dialog(page), 'Sostituisci').click();
  await rowOf(page, '26/12').getByText('aperta').waitFor();
  assert.equal((await state(page)).scen['26/12'].tables.length, 1);
  await saveAs(page);
  assert.equal(await dialog(page).count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the open evening is saved from the list of Altro', async () => {
  const { page, context, errors } = await openMore(browser, PHONE);
  assert.ok(await page.getByText('non ancora salvata').isVisible());
  await button(more(page), 'Salva').click();
  await page.getByText(/^salvata alle \d\d:\d\d$/).waitFor();
  assert.deepEqual(Object.keys((await state(page)).scen), ['31/12']);
  assert.ok(await more(page).getByRole('button', { name: 'Serate salvate 1' }).isVisible());
  assert.deepEqual(errors, []);
  await context.close();
});

test('a row swiped left shows "Elimina", which asks', async () => {
  const { page, context, errors } = await openMore(
    browser,
    { ...PHONE, ...withEvenings(['26/12', '24/12']) },
    /^Serate/,
  );
  assert.equal(await button(page, 'Elimina').count(), 0);
  const touch = await fingers(page);
  const box = await rowOf(page, '26/12').boundingBox();
  const from = { x: box.x + box.width * 0.7, y: box.y + box.height / 2 };
  await touch.drag(from, { x: from.x - 150, y: from.y });
  await button(page, 'Elimina').waitFor();
  assert.equal(await button(page, 'Elimina').count(), 1);
  // Swiped back, it hides again.
  await touch.drag({ x: from.x - 150, y: from.y }, from);
  await button(page, 'Elimina').waitFor({ state: 'hidden' });
  await touch.drag(from, { x: from.x - 150, y: from.y });
  await button(page, 'Elimina').click();
  await button(dialog(page), 'Annulla').click();
  assert.equal(Object.keys((await state(page)).scen).length, 2);
  await button(page, 'Elimina').click();
  await button(dialog(page), 'Elimina').click();
  await rowOf(page, '26/12').waitFor({ state: 'detached' });
  assert.deepEqual(Object.keys((await state(page)).scen), ['24/12']);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the saved evenings have a heading and no sentence, and keys and mouse still delete and rename', async () => {
  const { page, context, errors } = await openMore(
    browser,
    { ...PHONE, device: {}, ...withEvenings(['26/12', '24/12']) },
    /^Serate/,
  );
  assert.equal(await more(page).locator('.more-hint, .shared-head > :not(h3)').count(), 0);
  assert.ok(await heading(page, 'Su questo dispositivo').isVisible());
  // Keys.
  await button(page, 'Altre azioni per 26/12').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await button(dialog(page), 'Annulla').click();
  await page.keyboard.press('Escape');
  // Mouse, by the dots and by dragging the row.
  await button(page, 'Altre azioni per 26/12').click();
  // Its right side: with a mouse the dots are drawn over its left one.
  await button(page, 'Elimina').click({ position: { x: 80, y: 20 } });
  await button(dialog(page), 'Annulla').click();
  await button(page, 'Altre azioni per 26/12').click();
  await button(page, 'Elimina').waitFor({ state: 'hidden' });
  const box = await rowOf(page, '24/12').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 150, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await button(page, 'Elimina').click({ position: { x: 80, y: 20 } });
  await button(dialog(page), 'Elimina').click();
  await rowOf(page, '24/12').waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('a vertical swipe on a row scrolls the page', async () => {
  const names = Array.from({ length: 14 }, (_, i) => `Serata ${i + 1}`);
  const { page, context, errors } = await openMore(browser, { ...PHONE, ...withEvenings(names) }, /^Serate/);
  const touch = await fingers(page);
  const box = await rowOf(page, 'Serata 5').boundingBox();
  const from = { x: box.x + box.width * 0.5, y: box.y + box.height / 2 };
  await touch.drag(from, { x: from.x - 30, y: from.y - 200 }, 12);
  await page.waitForFunction(() => [...document.querySelectorAll('*')].some((e) => e.scrollTop > 50));
  assert.equal(await button(page, 'Elimina').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the same with the keyboard', async () => {
  const { page, context, errors } = await openMore(browser, withEvenings(['26/12']), /^Serate salvate/);
  await button(page, 'Nuova serata').focus();
  const menu = button(page, 'Altre azioni per 26/12');
  for (let i = 0; i < 6 && !(await menu.evaluate((e) => e === document.activeElement)); i++) {
    await page.keyboard.press('Tab');
  }
  assert.equal(await menu.evaluate((e) => getComputedStyle(e).opacity), '1');
  await page.keyboard.press('Enter');
  await button(page, 'Elimina').waitFor();
  assert.ok(await button(page, 'Elimina').evaluate((e) => e === document.activeElement));
  await page.keyboard.press('Escape');
  await button(page, 'Elimina').waitFor({ state: 'hidden' });
  await menu.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await dialog(page).waitFor();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.getByText('Nessuna serata salvata').waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

const group = (page, name) => page.getByRole('group', { name, exact: true });
/** The names of the two buttons of each distance. */
const BUTTONS = {
  'Sedia occupata': ['Sedia meno profonda', 'Sedia più profonda'],
  'Tra le sedie': ['Meno spazio tra le sedie', 'Più spazio tra le sedie'],
  'Sul lato': ['Meno spazio sul lato', 'Più spazio sul lato'],
  'Dietro, contro il muro': ['Meno spazio contro il muro', 'Più spazio contro il muro'],
  'Corsia dagli ingressi': ['Corsia più stretta', 'Corsia più larga'],
  'Festa: tra le file': ['Meno spazio tra le file', 'Più spazio tra le file'],
  'Festa: ai lati': ['Meno spazio ai lati', 'Più spazio ai lati'],
};
const minus = (page, name) => button(group(page, name), BUTTONS[name][0]);
const plus = (page, name) => button(group(page, name), BUTTONS[name][1]);
const drawing = (page) => page.getByRole('img', { name: /^Spazi in scala/ });

test('each space writes its field in steps of 5 cm, within its limits', async () => {
  const { page, context, errors } = await openMore(browser, {}, /^Spazi minimi/);
  for (const [name, key, start, low, high] of [
    ['Sedia occupata', 'chair', 45, 30, 80],
    ['Tra le sedie', 'seat', 45, 20, 150],
    ['Sul lato', 'side', 35, 20, 150],
    ['Dietro, contro il muro', 'wallc', 30, 0, 100],
    ['Corsia dagli ingressi', 'main', 90, 60, 180],
  ]) {
    await plus(page, name).click();
    await page.waitForFunction(([k, v]) => JSON.parse(localStorage.getItem('simSale2')).p[k] === v, [key, start + 5]);
    assert.ok((await group(page, name).textContent()).includes(`${start + 5} cm`), name);
    assert.equal(await drawing(page).getAttribute('aria-label'), `Spazi in scala, evidenziato: ${name}`);
    for (const [b, end] of [
      [minus(page, name), low],
      [plus(page, name), high],
    ]) {
      while (await b.isEnabled()) await b.click();
      await page.waitForFunction(([k, v]) => JSON.parse(localStorage.getItem('simSale2')).p[k] === v, [key, end]);
    }
    assert.ok((await drawing(page).textContent()).includes(String(high)), `${name} in the drawing`);
  }
  assert.deepEqual(errors, []);
  await context.close();
});

/** Of each row with a stepper: the left of its buttons, the spaces around its number, how far that is from the middle. */
const steppers = (rows) =>
  rows.evaluateAll((all) =>
    all.map((row) => {
      const number = row.querySelector('.stepper b');
      const [less, more] = [...row.querySelectorAll('.stepper button')].map((b) => b.getBoundingClientRect());
      const box = number.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(number);
      const text = range.getBoundingClientRect();
      return {
        columns: [less.left, more.left].map(Math.round),
        gaps: [box.left - less.right, more.left - box.right].map(Math.round),
        off: Math.abs((text.left + text.right) / 2 - (less.right + more.left) / 2),
        fits: text.left >= box.left && text.right <= box.right,
      };
    }),
  );

test('the number of a space is between its buttons as in a booking, in one column for every row', async () => {
  // One, two and three figures.
  const p = { chair: 45, seat: 110, side: 35, wallc: 0, main: 120, party: true, frow: 45, fside: 100 };
  const NARROW = { ...PHONE, viewport: { width: 360, height: 740 } };
  for (const [options, size] of [
    [PHONE, '100%'],
    [NARROW, '130%'],
    [TABLET, '100%'],
  ]) {
    const { page, context, errors } = await openMore(
      browser,
      { ...options, ...saved({ tables: [], res: [booked], p }) },
      /^Spazi minimi/,
    );
    await page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
    const found = [];
    for (const list of ['.space-list', '.spaces-rest']) {
      const rows = await steppers(page.locator(`${list} .space`));
      for (const row of rows) assert.deepEqual(row.columns, rows[0].columns, `${list} ${size}`);
      found.push(...rows);
    }
    assert.equal(found.length, 7);
    await tab(page, 'Prenotazioni').click();
    const list = page.getByRole('tabpanel', { name: 'Prenotazioni', exact: true });
    await list.getByRole('listitem').getByRole('button').first().click();
    const people = page.locator('.row').filter({ has: group(page, 'Persone') });
    await people.waitFor();
    const [brother] = await steppers(people);
    for (const row of found) {
      assert.deepEqual(row.gaps, brother.gaps);
      assert.ok(row.off < 1 && row.fits, JSON.stringify(row));
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('touching a row marks its distance', async () => {
  const { page, context } = await openMore(browser, PHONE, /^Spazi minimi/);
  assert.equal(await drawing(page).getAttribute('aria-label'), 'Spazi in scala');
  await page.getByText('passaggio senza sedie').tap();
  assert.equal(await drawing(page).getAttribute('aria-label'), 'Spazi in scala, evidenziato: Sul lato');
  await context.close();
});

test('a button kept pressed repeats, and stops when released', async () => {
  const { page, context, errors } = await openMore(browser, PHONE, /^Spazi minimi/);
  const b = plus(page, 'Tra le sedie');
  const box = await b.boundingBox();
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  // The plan is saved at each step, and again when a calculation that waited is done.
  await page.evaluate(() => {
    window.writes = [];
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (...args) {
      window.writes.push(performance.now());
      write.apply(this, args);
    };
  });
  const touch = await fingers(page);
  await touch.start(point);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('simSale2')).p.seat >= 70);
  await touch.end();
  const value = async () => Number((await group(page, 'Tra le sedie').textContent()).replace(/\D/g, ''));
  const stopped = await value();
  await page.waitForTimeout(500);
  assert.equal(await value(), stopped);
  assert.equal((await state(page)).p.seat, stopped);
  const writes = await page.evaluate(() => window.writes);
  const most = Math.ceil((writes.at(-1) - writes[0]) / 250) + 2;
  // What is over one write for each step comes from the calculations that waited.
  const waited = writes.length - (stopped - 45) / 5;
  assert.ok(waited > 0 && waited <= most, `${writes.length} writes, ${stopped} cm`);
  // One click is still one step.
  await b.tap();
  assert.equal(await value(), stopped + 5);
  assert.deepEqual(errors, []);
  await context.close();
});

test('"Regole da festa" shows its two distances, "Tavoli contro il muro" writes the wall', async () => {
  const { page, context, errors } = await openMore(browser, {}, /^Spazi minimi/);
  assert.equal(await group(page, 'Festa: tra le file').count(), 0);
  const party = page.getByRole('switch', { name: /^Regole da festa/ });
  await party.click();
  assert.equal((await state(page)).p.party, true);
  assert.ok((await party.textContent()).includes('45 cm tra le file, 30 cm ai lati, senza corsia'));
  await plus(page, 'Festa: tra le file').click();
  await minus(page, 'Festa: ai lati').click();
  await page.waitForFunction(() => {
    const { p } = JSON.parse(localStorage.getItem('simSale2'));
    return p.frow === 50 && p.fside === 25;
  });
  assert.equal(await drawing(page).getAttribute('aria-label'), 'Spazi in scala, evidenziato: Festa: ai lati');
  await party.click();
  assert.equal(await group(page, 'Festa: ai lati').count(), 0);
  const wall = page.getByRole('switch', { name: /^Tavoli contro il muro/ });
  await wall.click();
  assert.equal((await state(page)).p.wall, false);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the sizes of the rooms, and the square meters for each seat', async () => {
  const { page, context, errors } = await openMore(browser, saved({ tables: [at(1600, 800)], res: [] }), /^Spazi/);
  assert.ok(await heading(page, 'Sale').isVisible());
  const text = await more(page).textContent();
  assert.ok(text.includes('8,92 × 4,40 m, 39,25 m²'), text);
  assert.equal((text.match(/m² a coperto/g) ?? []).length, 1);
  assert.match(text, /Quadrata.*13,6 m² a coperto/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the drawing fits at every value', async () => {
  for (const p of [
    { chair: 80, seat: 150, side: 150, wallc: 100, main: 180 },
    { chair: 30, seat: 20, side: 20, wallc: 0, main: 60 },
  ]) {
    const { page, context, errors } = await openMore(
      browser,
      { ...PHONE, ...saved({ tables: [], res: [], p }) },
      /^Spazi/,
    );
    const box = await drawing(page).boundingBox();
    for (const label of await drawing(page).locator('.measure rect').all()) {
      const r = await label.boundingBox();
      assert.ok(r.x >= box.x - 0.5 && r.x + r.width <= box.x + box.width + 0.5, `across ${r.x} ${r.width}`);
      assert.ok(r.y >= box.y - 0.5 && r.y + r.height <= box.y + box.height + 0.5, `down ${r.y} ${r.height}`);
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('on a tablet the list stays on the left and the page opens on the right', async () => {
  const { page, context, errors } = await openMore(browser, TABLET);
  await heading(page, 'Spazi minimi').waitFor();
  assert.ok(await heading(page, 'Altro').isVisible());
  assert.equal(await button(page, 'Indietro').count(), 0);
  await more(page)
    .getByRole('button', { name: /^Serate salvate/ })
    .click();
  await heading(page, 'Serate salvate').waitFor();
  const list = await heading(page, 'Altro').boundingBox();
  const right = await heading(page, 'Serate salvate').boundingBox();
  assert.ok(list.x < 60 && right.x > 440, `${list.x} ${right.x}`);
  assert.equal(await page.evaluate(() => window.appBack()), true);
  await heading(page, 'Spazi minimi').waitFor();
  assert.equal(await tab(page, 'Altro').getAttribute('aria-selected'), 'true');
  assert.equal(await page.evaluate(() => window.appBack()), true);
  assert.equal(await tab(page, 'Live').getAttribute('aria-selected'), 'true');
  assert.deepEqual(errors, []);
  await context.close();
});

const layoutText = (page) => page.getByRole('textbox', { name: 'Copia o carica la disposizione' });

test('copy the layout as text, and load it back', async () => {
  const { page, context, errors } = await openMore(browser, PHONE, /^Copia o carica/);
  await page.evaluate(() => {
    const writeText = async (text) => (window.copied = text);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  });
  const text = await layoutText(page).inputValue();
  assert.equal(JSON.parse(text).length, 17);
  await button(page, 'Copia').click();
  await button(page, 'Copiato').waitFor();
  assert.equal(await page.evaluate(() => window.copied), text);

  await layoutText(page).fill('rotto');
  await button(page, 'Carica dal testo').click();
  await page.getByText('Testo non valido: incolla quello ottenuto con «Copia».').waitFor();
  assert.equal((await state(page)).tables.length, 17);

  await layoutText(page).fill(JSON.stringify(JSON.parse(text).slice(0, 2)));
  await button(page, 'Carica dal testo').click();
  await page.getByRole('button', { name: 'Annulla', exact: true }).waitFor();
  assert.equal(await tab(page, 'Pianta').getAttribute('aria-selected'), 'true');
  assert.equal((await state(page)).tables.length, 2);
  await button(page, 'Annulla').click();
  assert.equal((await state(page)).tables.length, 17);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the layout page closes with the back button, and on a tablet leaves the list', async () => {
  for (const options of [PHONE, TABLET]) {
    const { page, context, errors } = await openMore(browser, options, /^Copia o carica/);
    await layoutText(page).waitFor();
    if (options === TABLET) {
      assert.ok((await layoutText(page).boundingBox()).x > 440);
      assert.ok(await heading(page, 'Altro').isVisible());
      assert.equal(await button(page, 'Indietro').count(), 0, 'the list is the way back');
    }
    assert.equal(await page.evaluate(() => window.appBack()), true);
    await layoutText(page).waitFor({ state: 'hidden' });
    assert.equal(await tab(page, 'Altro').getAttribute('aria-selected'), 'true');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

const isFocused = (locator) => locator.evaluate((e) => e === document.activeElement);

test('on a tablet Escape closes the layout page, and the focus goes back to its row', async () => {
  const { page, context, errors } = await openMore(browser, TABLET, /^Copia o carica/);
  // The focus moves once the page is drawn.
  await page.waitForFunction(() => document.activeElement.matches('.text-page h2'));
  await page.keyboard.press('Escape');
  await layoutText(page).waitFor({ state: 'hidden' });
  // The page goes away first, then the focus comes back.
  await page.waitForFunction(() => /^Copia o carica/.test(document.activeElement.textContent.trim()));
  assert.ok(await isFocused(more(page).getByRole('button', { name: /^Copia o carica/ })));
  assert.deepEqual(errors, []);
  await context.close();
});

/** The arrow of the page shown: where it is, and how it looks with the focus of the keyboard. */
async function arrow(page) {
  const back = button(page, 'Indietro');
  assert.equal(await back.count(), 1);
  // The glass gets its edge one frame after the arrow appears.
  await page.waitForFunction(() => document.querySelector('.glass.back')?.style.backdropFilter);
  await page.keyboard.press('Shift');
  await back.focus();
  return back.evaluate((e) => {
    const { x, y, width, height } = e.getBoundingClientRect();
    const glass = getComputedStyle(e.parentElement);
    const own = getComputedStyle(e);
    return {
      box: [x, y, width, height],
      glass: [glass.backgroundColor, glass.boxShadow, glass.borderRadius, glass.backdropFilter.replace(/#[^)"]+/, '')],
      own: [own.backgroundColor, own.color, own.outline, own.outlineOffset, own.borderRadius],
      icon: e.innerHTML,
    };
  });
}
const INNER = {
  'Spazi minimi': (page) => openPage(page, /^Spazi minimi/),
  'Serate salvate': (page) => openPage(page, /^Serate salvate/),
  'Impostazioni collegamento': (page) => openPage(page, /^Impostazioni collegamento/),
  'Copia o carica la disposizione': (page) => openPage(page, /^Copia o carica/),
  'Incolla prenotazioni': (page) => openItem(page, 'Incolla prenotazioni'),
  'Copia come testo': (page) => openItem(page, 'Copia come testo'),
  'Genera un esempio': (page) => openItem(page, 'Genera un esempio'),
  'Tabella ogni 30 minuti': async (page) => {
    await tab(page, 'Serata').click();
    await page.getByRole('radio', { name: 'Riepilogo' }).click();
    await button(page, 'Tabella ogni 30 minuti').click();
  },
};
async function openPage(page, name) {
  await tab(page, 'Altro').click();
  await more(page).getByRole('button', { name }).click();
}
async function openItem(page, name) {
  await tab(page, 'Prenotazioni').click();
  await button(page, 'Altre azioni').click();
  await page.getByRole('menuitem', { name }).click();
}

test('the back arrow is the same on every inner page', async () => {
  // Without a clipboard the copied text has a page of its own.
  const init = () => Object.defineProperty(navigator, 'clipboard', { value: undefined });
  for (const options of [PHONE, TABLET])
    for (const colorScheme of ['light', 'dark']) {
      const device = { ...options.device, colorScheme };
      const { page, context, errors } = await openApp(browser, { ...options, device, init });
      let first;
      for (const [title, go] of Object.entries(INNER)) {
        await go(page);
        await heading(page, title).waitFor();
        const beside = options === TABLET && (await heading(page, 'Altro').isVisible());
        if (beside) {
          assert.equal(await button(page, 'Indietro').count(), 0, title);
          continue;
        }
        const shown = await arrow(page);
        first ??= shown;
        assert.deepEqual(shown, first, `${title}, ${colorScheme}`);
        await button(page, 'Indietro').click();
        await heading(page, title).waitFor({ state: 'hidden' });
      }
      // Clear of the edges as the floating controls are; on a tablet at the start of the column.
      const bar = await page.getByRole('tablist').boundingBox();
      assert.deepEqual(first.box, [options === TABLET ? (1280 - 640) / 2 : bar.x, bar.x, 48, 48]);
      assert.deepEqual(errors, []);
      await context.close();
    }
});

/** Without a clipboard the copied text has a page of its own. */
const noClipboard = () => Object.defineProperty(navigator, 'clipboard', { value: undefined });
/** The pages that fill the screen, with the button that must stay in sight. */
const FULL = {
  'Copia o carica la disposizione': 'Carica dal testo',
  'Incolla prenotazioni': 'Carica dal testo',
  'Copia come testo': 'Copia',
  'Genera un esempio': 'Genera e sostituisci',
};
const boxOf = (locator) => locator.evaluate((e) => e.getBoundingClientRect().toJSON());

test('the bar stays in sight on every inner page, and the buttons are above it', async () => {
  // As it is, with large text, and with the height that a keyboard leaves.
  const sizes = [
    [PHONE, PHONE.viewport],
    [PHONE, { width: 360, height: 740 }],
    [PHONE, { width: 360, height: 420 }],
    [TABLET, TABLET.viewport],
    [TABLET, { width: 1280, height: 440 }],
  ];
  for (const [options, viewport] of sizes) {
    const { page, context, errors } = await openApp(browser, { ...options, init: noClipboard });
    for (const [title, go] of Object.entries(INNER)) {
      await go(page);
      await heading(page, title).waitFor();
      await page.setViewportSize(viewport);
      const where = `${title}, ${viewport.width} x ${viewport.height}`;
      const covered = await page.getByRole('tab').evaluateAll((tabs) =>
        tabs
          .filter((tab) => {
            const { x, y, width, height } = tab.getBoundingClientRect();
            return tab.closest('[inert]') || !tab.contains(document.elementFromPoint(x + width / 2, y + height / 2));
          })
          .map((tab) => tab.textContent),
      );
      assert.deepEqual(covered, [], where);
      if (FULL[title]) {
        const bar = await boxOf(page.getByRole('tablist'));
        const act = await boxOf(button(page, FULL[title]));
        const beside = act.left > bar.right;
        assert.ok(act.bottom <= (beside ? viewport.height : bar.top), `${where}: ${act.bottom}, ${bar.top}`);
        const field = page.locator('.text-page textarea, .text-page .card');
        assert.ok((await boxOf(field)).height >= 90, where);
      }
      await page.setViewportSize(options.viewport);
      await page.evaluate(() => window.appBack());
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

/** Holds the questions to the engine until let go. */
const hold = (page) =>
  page.evaluate(() => {
    const send = Worker.prototype.postMessage;
    const held = [];
    Worker.prototype.postMessage = function (message) {
      held.push(() => send.call(this, message));
    };
    window.letGo = () => {
      Worker.prototype.postMessage = send;
      held.forEach((one) => one());
    };
  });

test('what was written in a page is not found in another evening', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, init: noClipboard });
  await INNER['Copia come testo'](page);
  await page.locator('.text-page textarea').fill('12');
  await tab(page, 'Altro').click();
  await INNER['Serate salvate'](page);
  await button(page, 'Nuova serata').click();
  await page.getByLabel('Nome', { exact: true }).fill('Prova');
  await button(page, 'Crea la serata').click();
  await tab(page, 'Prenotazioni').click();
  await page.locator('.bookings').waitFor();
  assert.equal(await page.locator('.text-page').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('during a calculation: a page being written stays, nothing is replaced, and "Ferma" is over the page', async () => {
  for (const options of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, options);
    await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem('simSale2'));
      localStorage.setItem('simSale2', JSON.stringify({ ...state, tables: [], sim: { ...state.sim, stock: 70 } }));
    });
    await page.reload();
    await tab(page, 'Prenotazioni').click();
    await hold(page);
    await button(page, 'Disponi i tavoli').click();
    await page.waitForFunction(() => document.documentElement.hasAttribute('data-busy'));
    await INNER['Genera un esempio'](page);
    assert.equal(await button(page, 'Genera e sostituisci').isDisabled(), true);
    await page.getByLabel('Gruppi', { exact: true }).fill('12');
    await page.evaluate(() => window.letGo());
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-busy'));
    assert.equal(await page.getByLabel('Gruppi', { exact: true }).inputValue(), '12');
    assert.equal(await button(page, 'Genera e sostituisci').isDisabled(), false);
    await button(page, 'Indietro').click();

    await hold(page);
    await button(page, 'Opzioni per disporre').click();
    await button(page, 'Rifai da zero').click();
    await INNER['Incolla prenotazioni'](page);
    const stop = button(page, 'Ferma');
    const over = (locator) =>
      locator.evaluate((e) => {
        const { x, y, width, height } = e.getBoundingClientRect();
        return e.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      });
    assert.equal(await over(stop), true);
    for (const name of ['Indietro', 'Copia', 'Carica dal testo'])
      assert.equal(await over(button(page, name)), true, name);
    await stop.click();
    await stop.waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('a page left by the bar is found again with what was written in it, until it is closed', async () => {
  for (const options of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, { ...options, init: noClipboard });
    for (const title of Object.keys(FULL)) {
      const inPage = page.locator('.text-page');
      const field =
        title === 'Genera un esempio' ? inPage.getByLabel('Gruppi', { exact: true }) : inPage.getByRole('textbox');
      await INNER[title](page);
      const first = await field.inputValue();
      await field.fill('12');
      const home = title.startsWith('Copia o carica') ? 'Altro' : 'Prenotazioni';
      for (const other of ['Serata', 'Pianta']) {
        await tab(page, other).click();
        assert.equal(await tab(page, other).getAttribute('aria-selected'), 'true');
        assert.equal(await inPage.count(), 0);
        await tab(page, home).click();
        assert.equal(await field.inputValue(), '12', title);
      }
      assert.equal(await page.evaluate(() => window.appBack()), true);
      await inPage.waitFor({ state: 'detached' });
      assert.equal(await tab(page, home).getAttribute('aria-selected'), 'true');
      // Closed by the person: it starts again.
      await INNER[title](page);
      assert.equal(await field.inputValue(), first, title);
      await page.evaluate(() => window.appBack());
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('the keys go from a page to the bar, not to the list it covers', async () => {
  const { page, context, errors } = await openApp(browser, PHONE);
  await INNER['Incolla prenotazioni'](page);
  await page.waitForFunction(() => document.activeElement.ariaLabel === 'Indietro');
  assert.equal(await page.locator('.bookings-list').isVisible(), false);
  const onTab = (name) => isFocused(tab(page, name));
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  assert.ok(await onTab('Prenotazioni'));
  // The arrows of the bar go on through the page left open.
  await page.keyboard.press('ArrowRight');
  assert.ok(await onTab('Serata'));
  await page.keyboard.press('ArrowLeft');
  await heading(page, 'Incolla prenotazioni').waitFor();
  assert.ok(await onTab('Prenotazioni'));
  await page.keyboard.press('ArrowLeft');
  assert.ok(await onTab('Pianta'));
  await page.keyboard.press('ArrowRight');
  await page.getByRole('textbox', { name: 'Incolla prenotazioni' }).press('Escape');
  await page.locator('.text-page').waitFor({ state: 'detached' });
  assert.ok(await page.locator('.bookings-list').isVisible());
  assert.ok(await onTab('Prenotazioni'));
  assert.deepEqual(errors, []);
  await context.close();
});

test('a page over the sheet of a group leaves the bar free, and the sheet is there when it closes', async () => {
  const { page, context, errors } = await openApp(browser, PHONE);
  await tab(page, 'Prenotazioni').click();
  await page.locator('.booking-row').first().click();
  const sheet = page.locator('.panel');
  await sheet.waitFor();
  const paste = async () => {
    await button(page, 'Altre azioni').click();
    await page.getByRole('menuitem', { name: 'Incolla prenotazioni' }).click();
    await heading(page, 'Incolla prenotazioni').waitFor();
  };
  await paste();
  assert.equal(await sheet.isVisible(), false);
  await page.evaluate(() => window.appBack());
  await sheet.waitFor();
  await paste();
  // Leaving the section closes the sheet, not the page.
  await tab(page, 'Serata').click();
  await tab(page, 'Prenotazioni').click();
  await heading(page, 'Incolla prenotazioni').waitFor();
  await button(page, 'Indietro').click();
  await page.locator('.text-page').waitFor({ state: 'detached' });
  assert.equal(await sheet.count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('on a tablet every full page is one column of 640 in the middle, in Altro as wide as its pages', async () => {
  const init = () => Object.defineProperty(navigator, 'clipboard', { value: undefined });
  /** Left edge and width of what the page of a title is made of. */
  const parts = (page, title) =>
    heading(page, title).evaluate((h) =>
      [...h.closest('header').parentElement.children].map((e) => {
        const { x, width } = e.getBoundingClientRect();
        return [x, width];
      }),
    );
  for (const viewport of [TABLET.viewport, { width: 960, height: 620 }]) {
    const { page, context, errors } = await openApp(browser, { ...TABLET, viewport, init });
    for (const title of ['Incolla prenotazioni', 'Copia come testo', 'Genera un esempio', 'Tabella ogni 30 minuti']) {
      await INNER[title](page);
      await heading(page, title).waitFor();
      for (const part of await parts(page, title))
        assert.deepEqual(part, [(viewport.width - 640) / 2, 640], `${title}, ${viewport.width}`);
      if (title === 'Incolla prenotazioni') {
        // A long line scrolls in the text, not the page.
        const text = page.getByRole('textbox', { name: title });
        await text.fill('Rossi;20:30;'.repeat(40));
        assert.ok(await text.evaluate((e) => e.scrollWidth > e.clientWidth));
        assert.ok(await text.evaluate((e) => e.parentElement.scrollWidth === e.parentElement.clientWidth));
      }
      await button(page, 'Indietro').click();
    }
    await INNER['Spazi minimi'](page);
    const [column] = await parts(page, 'Spazi minimi');
    await INNER['Copia o carica la disposizione'](page);
    await layoutText(page).waitFor();
    for (const part of await parts(page, 'Copia o carica la disposizione')) assert.deepEqual(part, column);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

/** Where the words of a title stand and how big they are. */
const titleOf = (locator) =>
  locator.evaluate((e) => {
    const range = document.createRange();
    range.selectNodeContents(e);
    const { x, y, height } = range.getBoundingClientRect();
    const { fontSize, fontWeight, letterSpacing } = getComputedStyle(e);
    return { x, middle: y + height / 2, fontSize, fontWeight, letterSpacing };
  });

test('the title of each section is in one place, and so is the title of each inner page', async () => {
  const init = () => Object.defineProperty(navigator, 'clipboard', { value: undefined });
  for (const options of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, { ...options, init });
    const tablet = options === TABLET;
    await tab(page, 'Prenotazioni').click();
    const section = await titleOf(heading(page, 'Prenotazioni'));
    assert.equal(section.x, tablet ? 24 : 20);
    assert.equal(section.fontSize, '30px');
    // The controls beside it are as high as the panel or the edge of the screen.
    const bar = await page.getByRole('tablist').boundingBox();
    assert.equal((await page.locator('.bookings-caps').boundingBox()).y, bar.x);
    await tab(page, 'Altro').click();
    assert.deepEqual(await titleOf(heading(page, 'Altro')), section);

    let first;
    for (const [title, go] of Object.entries(INNER)) {
      await go(page);
      await heading(page, title).waitFor();
      const shown = await titleOf(heading(page, title));
      assert.equal(shown.fontSize, '22px', title);
      const back = button(page, 'Indietro');
      if (await back.count()) {
        const arrow = await back.boundingBox();
        assert.equal(shown.x, arrow.x + arrow.width + 12, title);
      }
      // Its place from the left goes with the arrow, or with the list it is beside.
      delete shown.x;
      first ??= shown;
      assert.ok(Math.abs(shown.middle - first.middle) < 1, `${title}: ${shown.middle}, ${first.middle}`);
      assert.deepEqual({ ...shown, middle: 0 }, { ...first, middle: 0 }, title);
      if (await back.count()) await back.click();
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

/** The box of a field, with the letters written in it, and its ring with the focus of the keyboard. */
async function fieldLook(field) {
  await field.page().keyboard.press('Shift');
  // A card just opened takes the focus a frame later.
  await field.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await field.focus();
  return field.evaluate((e) => {
    const box = e.closest('.pill, .evening-date') ?? e;
    // The date is written beside its field, which lies unseen over the box.
    const { color, fontSize } = getComputedStyle(e.type === 'date' ? box : e);
    const { backgroundColor, borderRadius, height } = getComputedStyle(box);
    // Around the box, or around the field where it fills the box.
    const ringed = [box, e].find((el) => getComputedStyle(el).outlineStyle === 'solid');
    const ring = ringed && [getComputedStyle(ringed).borderRadius, ringed.offsetWidth === box.offsetWidth];
    return { backgroundColor, borderRadius, height, color, fontSize, ring };
  });
}
const FIELD_LOOK = { height: '44px', borderRadius: '22px', fontSize: '16px', ring: ['22px', true] };
const FIELDS = {
  'Tabella ogni 30 minuti': ['Apertura', 'Ultimo ingresso', 'Chiusura', 'Riassetto del tavolo, minuti'],
  'Genera un esempio': ['Gruppi', '% coppie', 'Variante casuale'],
  'Impostazioni collegamento': ['Indirizzo del server', 'Il tuo nome', 'Dispositivo', 'Codice di accesso'],
  'Serate salvate': ['Data', 'Nome'],
};

test('the fields to fill in look the same on every page', async () => {
  for (const options of [PHONE, TABLET])
    for (const colorScheme of ['light', 'dark']) {
      const device = { ...options.device, colorScheme };
      const { page, context, errors } = await openApp(browser, { ...options, device });
      let first;
      const same = async (label) => {
        const shown = await fieldLook(page.getByLabel(label, { exact: true }));
        first ??= shown;
        assert.deepEqual(shown, first, `${label}, ${colorScheme}`);
      };
      for (const [title, labels] of Object.entries(FIELDS)) {
        await INNER[title](page);
        await heading(page, title).waitFor();
        // The fields of Riepilogo are under its table.
        if (title.startsWith('Tabella')) await button(page, 'Indietro').click();
        if (title === 'Serate salvate') await button(page, 'Nuova serata').click();
        for (const label of labels) await same(label);
        if (await button(page, 'Indietro').isVisible()) await button(page, 'Indietro').click();
      }
      const { height, borderRadius, fontSize, ring } = first;
      assert.deepEqual({ height, borderRadius, fontSize, ring }, FIELD_LOOK);
      await tab(page, 'Prenotazioni').click();
      await page.locator('.booking-row').first().click();
      await same('Ora di arrivo');
      assert.deepEqual(errors, []);
      await context.close();
    }
});

test('on a small phone with large text no value lies over its label, nor out of its row', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, viewport: { width: 360, height: 740 } });
  await page.evaluate(() => (document.documentElement.style.fontSize = '130%'));
  const wrong = () =>
    page.locator('label.row').evaluateAll((rows) =>
      rows
        .filter((row) => {
          const [name, value] = [...row.children].map((e) => e.getBoundingClientRect());
          const beside = name.bottom > value.top && value.bottom > name.top;
          return (beside && name.right > value.left) || value.right > row.getBoundingClientRect().right + 0.5;
        })
        .map((row) => row.textContent),
    );
  await INNER['Genera un esempio'](page);
  assert.equal(await page.locator('label.row').count(), 7);
  assert.deepEqual(await wrong(), []);
  await button(page, 'Indietro').click();
  await page.locator('.booking-row').first().click();
  assert.equal(await page.locator('label.row').count(), 3);
  assert.deepEqual(await wrong(), []);
  assert.deepEqual(errors, []);
  await context.close();
});

test('an evening of the old app with the same name is not the open one', async () => {
  const state0 = { tables: [at(1600, 800)], res: [], scen: { '31/12': evening(1e12, [at(700, 700), at(1600, 800)]) } };
  const { page, context, errors } = await openMore(browser, saved(state0));
  assert.ok(await page.getByText('non ancora salvata').isVisible());
  await more(page)
    .getByRole('button', { name: /^Serate salvate/ })
    .click();
  await button(rowOf(page, '31/12'), 'Apri').waitFor();
  await saveAs(page);
  await button(dialog(page), 'Annulla').click();
  assert.equal((await state(page)).scen['31/12'].tables.length, 2);
  assert.deepEqual(errors, []);
  await context.close();
});

test('"Ripristina" appears when the open evening changes, asks, and brings it back', async () => {
  const { page, context, errors } = await openMore(browser, PHONE, /^Serate salvate/);
  await saveAs(page, '  Cena   di  gala ');
  const row = rowOf(page, 'Cena di gala');
  await row.getByText('aperta').waitFor();
  assert.equal((await state(page)).name, 'Cena di gala');
  assert.equal(await button(row, 'Ripristina').count(), 0);
  await page.reload();
  await tab(page, 'Altro').click();
  await more(page)
    .getByRole('button', { name: /^Serate salvate/ })
    .click();
  await row.getByText('aperta').waitFor();

  // One table less, as if moved on the plan.
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('simSale2'));
    s.tables.pop();
    localStorage.setItem('simSale2', JSON.stringify(s));
  });
  await page.reload();
  await tab(page, 'Altro').click();
  await more(page)
    .getByRole('button', { name: /^Serate salvate/ })
    .click();
  await button(row, 'Ripristina').click();
  await button(dialog(page), 'Annulla').click();
  assert.equal((await state(page)).tables.length, 16);
  await button(row, 'Ripristina').click();
  await button(dialog(page), 'Ripristina').click();
  // "aperta" is there all along: the button goes once the evening is back.
  await button(row, 'Ripristina').waitFor({ state: 'detached' });
  assert.equal((await state(page)).tables.length, 17);
  await page.waitForFunction(() => document.activeElement.matches('li.evening'));
  assert.deepEqual(errors, []);
  await context.close();
});

test('"Apri" asks only when something is not saved', async () => {
  const { page, context, errors } = await openMore(browser, {}, /^Serate salvate/);
  await saveAs(page, 'A');
  await rowOf(page, 'A').getByText('aperta').waitFor();
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('simSale2'));
    s.scen.B = { ...s.scen.A, tables: s.scen.A.tables.slice(0, 2), savedAt: 1 };
    localStorage.setItem('simSale2', JSON.stringify(s));
  });
  const reopen = async () => {
    await page.reload();
    await tab(page, 'Altro').click();
    await more(page)
      .getByRole('button', { name: /^Serate salvate/ })
      .click();
  };
  await reopen();
  await button(rowOf(page, 'B'), 'Apri').click();
  await rowOf(page, 'B').getByText('aperta').waitFor();
  assert.equal(await dialog(page).count(), 0);
  assert.ok(await isFocused(rowOf(page, 'B')));

  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('simSale2'));
    s.tables.pop();
    localStorage.setItem('simSale2', JSON.stringify(s));
  });
  await reopen();
  await button(rowOf(page, 'A'), 'Apri').click();
  assert.ok(await dialog(page).getByText('Hai modifiche non salvate. Aprire lo stesso?').isVisible());
  await button(dialog(page), 'Annulla').click();
  assert.equal((await state(page)).tables.length, 1);
  await button(rowOf(page, 'A'), 'Apri').click();
  await button(dialog(page), 'Apri').click();
  await rowOf(page, 'A').getByText('aperta').waitFor();
  assert.equal((await state(page)).tables.length, 17);
  assert.deepEqual(errors, []);
  await context.close();
});

test('after the first start, with nothing touched, "Apri" opens at once', async () => {
  const { page, context, errors } = await openMore(browser, {}, /^Serate salvate/);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('simSale2')).fresh);
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('simSale2'));
    s.scen.B = { tables: [], res: [], zones: [], savedAt: 1 };
    localStorage.setItem('simSale2', JSON.stringify(s));
  });
  await page.reload();
  await tab(page, 'Altro').click();
  await more(page)
    .getByRole('button', { name: /^Serate salvate/ })
    .click();
  await button(rowOf(page, 'B'), 'Apri').click();
  await rowOf(page, 'B').getByText('aperta').waitFor();
  assert.equal(await dialog(page).count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

/** The first opening, held while it arranges the sample groups. */
async function openArranging(browser) {
  const context = await browser.newContext(PHONE.device);
  const page = await context.newPage();
  await page.setViewportSize(PHONE.viewport);
  await page.addInitScript(() => {
    // The live state, to change it as other parts of the app would.
    window.claude = { hot: { snapshot: (take) => (window.live = take) } };
    const later = window.setTimeout;
    const held = [];
    window.setTimeout = (run, ms, ...args) => (ms === 0 ? held.push(run) : later(run, ms, ...args));
    window.release = () => {
      window.setTimeout = later;
      held.forEach((run) => run());
    };
  });
  await page.goto('file://' + APP);
  await page.locator('html[data-busy]').waitFor();
  return { page, context };
}

test('while the tables are being arranged, no evening is saved or opened and no text loads', async () => {
  const { page, context } = await openArranging(browser);
  await page.evaluate(() => (window.live().scen.B = { tables: [], res: [], zones: [], savedAt: 1 }));
  await tab(page, 'Altro').click();
  assert.ok(await button(more(page), 'Salva').isDisabled());
  await more(page)
    .getByRole('button', { name: /^Copia o carica/ })
    .click();
  assert.ok(await button(page, 'Carica dal testo').isDisabled());
  await page.evaluate(() => window.appBack());
  await more(page)
    .getByRole('button', { name: /^Serate salvate/ })
    .click();
  assert.ok(await button(page, 'Nuova serata').isDisabled());
  assert.ok(await button(rowOf(page, 'B'), 'Apri').isDisabled());
  for (const off of [button(page, 'Nuova serata'), button(rowOf(page, 'B'), 'Apri')]) {
    assert.equal(await off.evaluate((e) => getComputedStyle(e).opacity), '0.4');
  }
  await openCard(page);
  assert.ok(await button(saveForm(page), 'Salva').isDisabled());
  await nameField(page).press('Enter');
  assert.deepEqual(await page.evaluate(() => Object.keys(window.live().scen)), ['B']);
  await page.evaluate(() => window.release());
  await page.locator('html:not([data-busy])').waitFor();
  await saveAs(page);
  await rowOf(page, '31/12').getByText('aperta').waitFor();
  await context.close();
});

test('a reservation added during the first arrangement does not count as untouched', async () => {
  const { page, context } = await openArranging(browser);
  await page.evaluate(() => {
    const { res } = window.live();
    res.push({ ...res[0], id: 999 });
    window.release();
  });
  await page.locator('html:not([data-busy])').waitFor();
  await tab(page, 'Altro').click();
  assert.equal((await state(page)).res.at(-1).id, 999);
  assert.equal((await state(page)).fresh, undefined);
  await context.close();
});

test('a text with something that is not a table leaves the plan alone', async () => {
  const { page, context, errors } = await openMore(browser, PHONE, /^Copia o carica/);
  for (const text of ['[1,2,3]', '["a"]', '[{"id":1,"n":"Rossi","p":4}]']) {
    await layoutText(page).fill(text);
    await button(page, 'Carica dal testo').click();
    await page.getByText('Testo non valido: incolla quello ottenuto con «Copia».').waitFor();
    assert.equal((await state(page)).tables.length, 17, text);
  }
  assert.deepEqual(errors, []);
  await context.close();
});

/** A pointer event of one finger on the button, without the others knowing. */
const pointer = (locator, type, pointerId) =>
  locator.dispatchEvent(type, { pointerId, button: 0, pointerType: 'touch', bubbles: true });

test('a held button stops with a second finger, a cancel, or the app leaving', async () => {
  const { page, context, errors } = await openMore(browser, PHONE, /^Spazi minimi/);
  const b = plus(page, 'Tra le sedie');
  const value = async () => Number((await group(page, 'Tra le sedie').textContent()).replace(/\D/g, ''));
  const still = async (what) => {
    const before = await value();
    await page.waitForTimeout(600);
    assert.equal(await value(), before, what);
  };
  await pointer(b, 'pointerdown', 1);
  await pointer(b, 'pointerdown', 2);
  await pointer(b, 'pointerup', 1);
  await pointer(b, 'pointerup', 2);
  await still('two overlapping taps');
  for (const stop of [
    () => pointer(b, 'pointercancel', 3),
    () => page.evaluate(() => window.dispatchEvent(new Event('blur'))),
    () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))),
  ]) {
    const before = await value();
    await pointer(b, 'pointerdown', 3);
    await page.waitForTimeout(600);
    await stop();
    assert.ok((await value()) > before, 'repeats while held');
    await still(String(stop));
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('on a touch screen the dots take no room and no touches', async () => {
  const { page, context } = await openMore(browser, { ...PHONE, ...withEvenings(['26/12']) }, /^Serate/);
  const dots = button(page, 'Altre azioni per 26/12');
  const [width, events] = await dots.evaluate((e) => [e.offsetWidth, getComputedStyle(e).pointerEvents]);
  assert.ok(width <= 1 && events === 'none', `${width} ${events}`);
  await context.close();
});

test('a swiped row keeps the name of the evening where it can be read', async () => {
  const name = 'Cena di capodanno della ditta Rossi e figli';
  const { page, context } = await openMore(browser, { ...PHONE, ...withEvenings([name]) }, /^Serate/);
  const text = page.getByText(name, { exact: true });
  const before = await text.boundingBox();
  const touch = await fingers(page);
  const from = { x: before.x + before.width * 0.9, y: before.y + before.height / 2 };
  await touch.drag(from, { x: from.x - 150, y: from.y });
  const remove = button(page, 'Elimina');
  await remove.waitFor();
  await page.waitForTimeout(300);
  const after = await text.boundingBox();
  assert.equal(after.x, before.x);
  assert.ok(after.x + after.width <= (await remove.boundingBox()).x);
  assert.equal(await button(rowOf(page, name), 'Apri').count(), 0);
  await context.close();
});

test('each room has the square sign of the plan, and the words start under its name', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const options = { ...TABLET, device: { ...TABLET.device, colorScheme } };
    const { page, context, errors } = await openApp(browser, options);
    const signs = (selector, pseudo) =>
      page.locator(selector).evaluateAll((all, pseudo) => {
        const props = ['display', 'width', 'height', 'marginRight', 'borderRadius', 'backgroundColor'];
        return all.map((e) => props.map((p) => getComputedStyle(e, pseudo)[p]));
      }, pseudo);
    const plan = await signs('.legend li span', '::before');
    assert.equal(new Set(plan.map((s) => s.at(-1))).size, 3, String(plan));
    await tab(page, 'Altro').click();
    await more(page)
      .getByRole('button', { name: /^Spazi minimi/ })
      .click();
    await page.locator('.room-dot').first().waitFor();
    assert.deepEqual(await signs('.room-dot'), plan, colorScheme);
    const starts = await page.locator('.room-size').evaluateAll((rooms) =>
      rooms.map((room) => {
        const left = (node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return range.getClientRects()[0].left;
        };
        const small = room.querySelector('small');
        return [room.querySelector('.room-dot').nextSibling, small.firstChild, ...small.children].map(left);
      }),
    );
    for (const [name, ...words] of starts) {
      assert.equal(words.length, 3);
      for (const x of words) assert.ok(Math.abs(x - name) < 0.5, `${x} under ${name}`);
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('the line of the open evening says when it has changes to save', async () => {
  for (const options of [PHONE, TABLET]) {
    const { page, context, errors } = await openMore(browser, options);
    const line = (text) => more(page).locator('.action small').filter({ hasText: text });
    await line(/^non ancora salvata$/).waitFor();
    await button(more(page), 'Salva').click();
    await line(/^salvata alle \d\d:\d\d$/).waitFor();
    if (options === PHONE) {
      await more(page)
        .getByRole('button', { name: /^Spazi minimi/ })
        .click();
    }
    await page.getByRole('switch', { name: /^Regole da festa/ }).click();
    if (options === PHONE) await button(page, 'Indietro').click();
    await line(/^modifiche non salvate$/).waitFor();
    await button(more(page), 'Salva')
      .or(button(more(page), 'Salvata'))
      .first()
      .click();
    await line(/^salvata alle \d\d:\d\d$/).waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('an old name with double spaces is written over, not saved twice', async () => {
  const old = 'Cena  di   gala';
  const scen = { [old]: evening(1e12) };
  for (const opened of [true, false]) {
    const state0 = { tables: [at(1600, 800)], res: [], scen, ...(opened && { name: old, opened: old }) };
    const { page, context, errors } = await openMore(browser, saved(state0), /^Serate salvate/);
    await saveAs(page, opened ? undefined : 'Cena di gala');
    if (!opened) await button(dialog(page), 'Sostituisci').click();
    await rowOf(page, 'Cena di gala').getByText('aperta').waitFor();
    assert.equal(await dialog(page).count(), 0);
    const now = await state(page);
    assert.deepEqual(Object.keys(now.scen), ['Cena di gala']);
    assert.equal(now.scen['Cena di gala'].tables.length, 1);
    assert.ok(now.scenDel[old]);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('the lines of a room start under its name, not under the dot', async () => {
  for (const options of [PHONE, TABLET]) {
    const { page, context } = await openMore(browser, options, /^Spazi minimi/);
    const lefts = await page.locator('.room-size .row-text').evaluateAll((rooms) =>
      rooms.map((room) => {
        const left = (node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return range.getClientRects()[0].left;
        };
        const name = [...room.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent);
        const small = room.querySelector('small');
        const lines = [small.firstChild, small.querySelector('.each')].filter(Boolean);
        return [left(name), ...lines.map(left)];
      }),
    );
    assert.equal(lefts.length, 3);
    for (const [name, ...lines] of lefts) {
      for (const line of lines) assert.ok(Math.abs(line - name) < 1, `${line} ${name}`);
    }
    await context.close();
  }
});

test('the words of a space keep off the lines as in the other rows, and a row of one line stays 52 high', async () => {
  // Narrow enough for words on three lines.
  const small = { ...PHONE, viewport: { width: 340, height: 740 } };
  for (const options of [small, PHONE, TABLET]) {
    const { page, context } = await openMore(browser, options, /^Spazi minimi/);
    await page.getByRole('switch', { name: /^Regole da festa/ }).click();
    const { above, rows } = await page.locator('.spaces').evaluate((spaces) => ({
      above: parseFloat(getComputedStyle(spaces.querySelector('.room-size .row')).paddingTop),
      rows: [...spaces.querySelectorAll('.space')].map((row) => {
        const range = document.createRange();
        range.selectNodeContents(row.querySelector('.row-text'));
        const words = range.getBoundingClientRect();
        const box = row.getBoundingClientRect();
        const top = box.top + parseFloat(getComputedStyle(row).borderTopWidth);
        return {
          top: words.top - top,
          bottom: box.bottom - words.bottom,
          height: box.bottom - top,
          words: words.height,
        };
      }),
    }));
    assert.equal(rows.length, 7);
    if (options === small)
      assert.ok(
        rows.some((r) => r.words > 45),
        'no row on three lines',
      );
    for (const r of rows) {
      // The box of the letters can stand 1 px over its line.
      assert.ok(Math.min(r.top, r.bottom) >= above - 1, JSON.stringify({ above, ...r }));
      if (r.words < 25) assert.ok(Math.abs(r.height - 52) < 0.1, JSON.stringify(r));
    }
    await context.close();
  }
});

test('a name typed as soon as the page opens is not written over', async () => {
  // Frames that come late, as on a busy device.
  const late = () => {
    const wait = window.setTimeout;
    window.setTimeout = (done, ms) => wait(done, Math.max(ms, 500));
    window.requestAnimationFrame = (done) => window.setTimeout(() => done(performance.now()), 500);
  };
  const { page, context, errors } = await openMore(browser, { ...PHONE, init: late }, /^Serate salvate/);
  await button(page, 'Nuova serata').click();
  const field = page.getByRole('form', { name: 'Nuova serata' }).getByRole('textbox', { name: 'Nome' });
  await field.fill('Vigilia');
  await page.waitForTimeout(700);
  assert.equal(await field.inputValue(), 'Vigilia');
  assert.deepEqual(errors, []);
  await context.close();
});

test('the spaces cannot change while the tables are arranged', async () => {
  const { page, context } = await openArranging(browser);
  await tab(page, 'Altro').click();
  await more(page)
    .getByRole('button', { name: /^Spazi minimi/ })
    .click();
  const controls = [button(page, 'Sedia più profonda'), page.getByRole('switch', { name: /Regole da festa/ })];
  for (const control of controls) assert.equal(await control.isDisabled(), true);
  await page.evaluate(() => window.release());
  await page.locator('html:not([data-busy])').waitFor();
  for (const control of controls) assert.equal(await control.isDisabled(), false);
  await context.close();
});

test('a space is saved as soon as the button is pressed', async () => {
  const { page, context, errors } = await openMore(browser, PHONE, /^Spazi minimi/);
  // The second press comes before the plan may be calculated again.
  const saved = await page.getByRole('button', { name: 'Sedia più profonda' }).evaluate(async (more) => {
    more.click();
    await new Promise((done) => setTimeout(done, 30));
    more.click();
    return JSON.parse(localStorage.getItem('simSale2')).p.chair;
  });
  assert.equal(saved, 55);
  assert.deepEqual(errors, []);
  await context.close();
});

const ASKS = 'Le modifiche alle prenotazioni fatte dopo si perdono.';
const booked = { id: 1, n: 'Verdi', t: '20:30', p: 4, d: 120, r: '', sh: 'A' };

test('"Annulla" asks before it drops changes made after an opening', async () => {
  const scen = { Vigilia: { ...evening(1e12, [at(700, 700)]), res: [booked] } };
  const { page, context, errors } = await openMore(
    browser,
    { ...PHONE, ...saved({ tables: [at(1600, 800)], res: [], scen }) },
    /^Serate salvate/,
  );
  const question = page.locator('dialog.confirm');
  await button(rowOf(page, 'Vigilia'), 'Apri').click();
  await button(dialog(page), 'Apri').click();
  await rowOf(page, 'Vigilia').getByText('aperta').waitFor();
  // A change that is no step of its own: a group added.
  await tab(page, 'Prenotazioni').click();
  await button(page.getByRole('tabpanel', { name: 'Prenotazioni' }), 'Aggiungi').click();
  await button(dialog(page), 'Chiudi').click();
  await dialog(page).waitFor({ state: 'detached' });
  await tab(page, 'Pianta').click();
  await button(page, 'Annulla').click();
  assert.equal(await question.getByRole('heading').textContent(), 'Torni alla serata «31/12»?');
  assert.ok(await question.getByText(ASKS, { exact: true }).isVisible());
  assert.equal(await button(question, 'Torna indietro').getAttribute('class'), 'primary');
  await button(question, 'Annulla').click();
  await question.waitFor({ state: 'detached' });
  assert.equal((await state(page)).res.length, 2);
  await button(page, 'Annulla').click();
  await button(question, 'Torna indietro').click();
  await question.waitFor({ state: 'detached' });
  assert.equal((await state(page)).name, '31/12');
  assert.deepEqual((await state(page)).res, []);
  assert.deepEqual(errors, []);
  await context.close();
});

test('each room of Spazi minimi says its tables and seats', async () => {
  for (const options of [PHONE, TABLET]) {
    const { page, context, errors } = await openMore(browser, options, /^Spazi minimi/);
    const rooms = await page.locator('.room-size').allTextContents();
    const names = await page.locator('[data-table]').evaluateAll((all) => all.map((e) => e.dataset.table));
    for (const [i, [letter, seats]] of [
      ['S', 6],
      ['R', 46],
      ['Q', 75],
    ].entries()) {
      const n = names.filter((name) => name.startsWith(letter)).length;
      const text = `${n} ${n === 1 ? 'tavolo' : 'tavoli'}, ${seats} coperti`;
      assert.ok(rooms[i].includes(text), `${rooms[i]}: ${text}`);
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});
