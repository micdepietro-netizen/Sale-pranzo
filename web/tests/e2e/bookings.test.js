// The Prenotazioni section: the list, the panel of a group and the menus.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { fingers, launch, openApp, idle } = browserHelpers;

const PHONE = { viewport: { width: 412, height: 892 }, device: { hasTouch: true, isMobile: true } };
const TABLET = { viewport: { width: 1280, height: 800 }, device: { hasTouch: true, isMobile: true } };

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const section = (page) => page.getByRole('tabpanel', { name: 'Prenotazioni', exact: true });
const panel = (page) => page.getByRole('dialog');
const rows = (page) => section(page).getByRole('listitem').getByRole('button');
const names = async (page) => (await rows(page).locator('b').allTextContents()).map(String);
const row = (page, name) => rows(page).filter({ has: page.getByText(name, { exact: true }) });
const times = (page) => section(page).getByRole('heading', { level: 2 }).allTextContents();
const item = async (page, from, name) => {
  await button(section(page), from).click();
  const menuItem = page.getByRole('menu').locator('button').filter({ hasText: name });
  await menuItem.click();
};

/** The app on Prenotazioni, with its own state if there is one. */
async function open(size = PHONE, data, init) {
  const scripts = data && [
    (s) => localStorage.getItem('simSale2') ?? localStorage.setItem('simSale2', s),
    JSON.stringify(data),
  ];
  const app = await openApp(browser, { ...size, init: init ?? scripts });
  await app.page.getByRole('tab', { name: 'Prenotazioni', exact: true }).click();
  return app;
}
const booking = (id, n, t, p, o) => ({ id, n, t, p, d: 120, r: '', sh: 'A', ...o });
const table = (x, o) => ({ id: 'T' + x, x, y: 200, k: 2, h: [1, 1], p: null, ...o });
const three = () => ({
  tables: [table(150, { p: 1 }), table(600, {})],
  res: [booking(1, 'Verdi', '21:00', 4), booking(2, 'Bassi', '19:30', 2), booking(3, 'Alti', '21:00', 6)],
  nid: 4,
});
const answer = async (page, name) => {
  const dialog = page.locator('dialog.confirm');
  await dialog.getByRole('button', { name, exact: true }).click();
  // The answer arrives when the dialog is taken out of the page.
  await dialog.waitFor({ state: 'detached' });
};
const finish = async ({ context, errors }) => {
  assert.deepEqual(errors, []);
  await context.close();
};

test('opens by time, and the other orders have no time headings', async () => {
  const app = await open(PHONE, three());
  const { page } = app;
  assert.deepEqual(await times(page), ['19:30', '21:00']);
  assert.deepEqual(await names(page), ['Bassi', 'Verdi', 'Alti']);
  await button(section(page), 'Ordina').click();
  assert.deepEqual(
    await page
      .getByRole('menuitemradio')
      .allInnerTexts()
      .then((all) => all.map((t) => t.trim())),
    ['Orario', 'Nome', 'Persone', 'Sala', 'Come inserite'],
  );
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('menu').count(), 0);
  for (const [order, list] of [
    ['Nome', ['Alti', 'Bassi', 'Verdi']],
    ['Persone', ['Alti', 'Verdi', 'Bassi']],
    ['Sala', ['Verdi', 'Alti', 'Bassi']],
    ['Come inserite', ['Verdi', 'Bassi', 'Alti']],
    ['Orario', ['Bassi', 'Verdi', 'Alti']],
  ]) {
    await item(page, 'Ordina', order);
    assert.deepEqual(await names(page), list, order);
    assert.equal((await times(page)).length, order === 'Orario' ? 2 : 0, order);
  }
  // Ordering the list does not change what is saved.
  assert.deepEqual(
    (await state(page)).res.map((r) => r.n),
    ['Verdi', 'Bassi', 'Alti'],
  );
  await finish(app);
});

test('"Aggiungi" puts a group first and opens it with the name selected', async () => {
  const app = await open(PHONE, three());
  const { page } = app;
  await button(section(page), 'Aggiungi').click();
  const name = panel(page).getByRole('textbox', { name: 'Nome' });
  assert.equal(await name.evaluate((e) => e === document.activeElement && e.selectionEnd - e.selectionStart), 5);
  await page.keyboard.type('Neri <&>');
  await page.keyboard.press('Enter');
  assert.equal((await state(page)).res[0].n, 'Neri <&>');
  assert.deepEqual(await names(page), ['Bassi', 'Neri <&>', 'Verdi', 'Alti']);
  await button(panel(page), 'Chiudi').click();
  assert.equal(await row(page, 'Neri <&>').evaluate((e) => e === document.activeElement), true);
  await finish(app);
});

for (const viewport of [PHONE.viewport, { width: 360, height: 740 }]) {
  test(`a new group is scrolled to, above the sheet, at ${viewport.width} x ${viewport.height}`, async () => {
    const app = await open({ ...PHONE, viewport });
    const { page } = app;
    await button(section(page), 'Aggiungi').click();
    await panel(page).waitFor();
    await page.waitForFunction(() => {
      const row = document.querySelector('[aria-current="true"]').getBoundingClientRect();
      const sheet = document.querySelector('[role="dialog"]').getBoundingClientRect();
      const head = document.querySelector('.bookings-head').getBoundingClientRect();
      return row.top >= head.bottom - 1 && row.bottom <= sheet.top + 1;
    });
    await finish(app);
  });
}

test('every field writes the field of today, within its limits', async () => {
  const app = await open(PHONE, three());
  const { page } = app;
  const scroll = section(page).locator('.bookings-list');
  await row(page, 'Verdi').click();
  assert.equal(await scroll.evaluate((e) => e.scrollTop), 0);
  const of = async () => (await state(page)).res[0];
  const press = (name, times = 1) =>
    button(panel(page), name)
      .click({ clickCount: 1 })
      .then(() => (times > 1 ? press(name, times - 1) : null));

  // Saved within a quarter of a second.
  const saved = (key, value) =>
    page.waitForFunction(([k, v]) => JSON.parse(localStorage.getItem('simSale2')).res[0][k] === v, [key, value]);
  await press('Una persona in più');
  await saved('p', 5);
  await press('Una persona in meno', 4);
  await saved('p', 1);
  assert.equal(await button(panel(page), 'Una persona in meno').isDisabled(), true);
  await press('Durata più lunga');
  await saved('d', 125);
  await press('Un tavolo in più');
  await saved('tv', 2);
  await panel(page).getByRole('radio', { name: 'A L' }).click();
  assert.equal((await of()).sh, 'L');
  await panel(page).getByRole('combobox', { name: 'Sala' }).selectOption('Saletta');
  assert.equal((await of()).r, 'S');
  await panel(page).getByRole('combobox', { name: 'Capotavola' }).selectOption('No');
  assert.equal((await of()).cap, 'no');
  const time = panel(page).getByLabel('Ora di arrivo');
  await time.fill('22:15');
  assert.equal((await of()).t, '22:15');
  // "Clear" in Android's time picker: the field keeps the focus and shows the saved time again.
  await time.fill('');
  assert.equal(await time.inputValue(), '22:15');
  await time.blur();
  assert.equal((await of()).t, '22:15');
  assert.equal(await time.inputValue(), '22:15');
  const name = panel(page).getByRole('textbox', { name: 'Nome' });
  await name.fill('   ');
  await name.blur();
  assert.equal((await of()).n, 'Verdi');
  assert.equal(await name.inputValue(), 'Verdi');
  await finish(app);
});

test('closing with Escape or going back keeps the name just written', async () => {
  const app = await open(PHONE, three());
  const { page } = app;
  await row(page, 'Verdi').click();
  await panel(page).getByRole('textbox', { name: 'Nome' }).fill('Gialli');
  await page.evaluate(() => window.appBack());
  await panel(page).waitFor({ state: 'detached' });
  assert.equal((await state(page)).res[0].n, 'Gialli');
  await finish(app);
});

test('back closes the menu first, and leaves the panel of a group open', async () => {
  const app = await open(TABLET, three());
  const { page } = app;
  await row(page, 'Verdi').click();
  await button(section(page), 'Altre azioni').click();
  await page.evaluate(() => window.appBack());
  assert.equal(await page.getByRole('menu').count(), 0);
  assert.equal(await panel(page).count(), 1);
  await page.evaluate(() => window.appBack());
  await panel(page).waitFor({ state: 'detached' });
  await finish(app);
});

test('"Vedi in pianta" touches the table; a group without one cannot', async () => {
  const app = await open(PHONE, three());
  const { page } = app;
  await row(page, 'Bassi').click();
  assert.equal(await button(panel(page), 'Vedi in pianta').isDisabled(), true);
  await row(page, 'Verdi').evaluate((e) => e.click());
  await button(panel(page), 'Vedi in pianta').click();
  assert.equal(await page.getByRole('tab', { name: 'Pianta' }).getAttribute('aria-selected'), 'true');
  const touched = page.locator('[data-table][aria-pressed="true"]');
  assert.equal(await touched.count(), 1);
  assert.equal(await panel(page).getByRole('heading', { name: 'Verdi' }).count(), 1);
  await finish(app);
});

test('"Elimina" asks, then removes the group and frees its table', async () => {
  const app = await open(PHONE, three());
  const { page } = app;
  await row(page, 'Verdi').click();
  await button(panel(page).first(), 'Elimina').click();
  await answer(page, 'Annulla');
  assert.equal((await state(page)).res.length, 3);
  await button(panel(page), 'Elimina').click();
  await answer(page, 'Elimina');
  const now = await state(page);
  assert.deepEqual(
    now.res.map((r) => r.n),
    ['Bassi', 'Alti'],
  );
  assert.equal(now.tables[0].p, null);
  assert.equal(await panel(page).count(), 0);
  await finish(app);
});

test('the header counts groups and people, and in red only those with no place', async () => {
  // Forty people and no table that large: the simulation loses them.
  const data = { tables: [table(150, {})], res: [booking(1, 'Uno', '20:30', 2), booking(2, 'Tanti', '20:30', 40)] };
  const app = await open(PHONE, data);
  const { page } = app;
  const header = section(page).locator('header').first();
  assert.match(await header.textContent(), /2 gruppi, 42 persone, 1 senza tavolo/);
  assert.match(await row(page, 'Tanti').textContent(), /!.*senza tavolo/);
  assert.match(await row(page, 'Uno').textContent(), /da disporre.*fino alle 22:30/);
  await finish(app);
});

test('copy gives the text of today, on a page when there is no clipboard', async () => {
  const app = await open();
  const { page } = app;
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text) => (window.copied = text) },
      configurable: true,
    });
  });
  await item(page, 'Altre azioni', 'Copia come testo');
  await section(page).getByText('Prenotazioni copiate').waitFor();
  assert.equal((await page.evaluate(() => window.copied)).split('\n')[0], 'Gruppo 1;20:30;4;120;;A;;1');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new Error('no')) },
      configurable: true,
    });
  });
  await item(page, 'Altre azioni', 'Copia come testo');
  const text = await panel(page).getByRole('textbox').inputValue();
  assert.equal(text.split('\n')[0], 'Gruppo 1;20:30;4;120;;A;;1');
  await button(panel(page), 'Indietro').click();
  await panel(page).waitFor({ state: 'detached' });
  await finish(app);
});

test('paste asks before replacing; wrong text changes nothing and says so', async () => {
  const app = await open(PHONE, three());
  const { page } = app;
  await item(page, 'Altre azioni', 'Incolla prenotazioni');
  const text = panel(page).getByRole('textbox');
  await text.fill('nothing here');
  await button(panel(page), 'Carica dal testo').click();
  await panel(page).getByRole('alert').getByText('Nessuna prenotazione nel testo').waitFor();
  assert.equal((await state(page)).res.length, 3);
  await text.fill('Rosa;20:00;3');
  await button(panel(page), 'Carica dal testo').click();
  await answer(page, 'Annulla');
  assert.equal((await state(page)).res.length, 3);
  await button(panel(page), 'Carica dal testo').click();
  await answer(page, 'Sostituisci');
  const now = await state(page);
  assert.deepEqual(
    now.res.map((r) => [r.n, r.p]),
    [['Rosa', 3]],
  );
  assert.equal(now.tables[0].p, null);
  assert.equal(await panel(page).count(), 0);
  await finish(app);
});

test('paste with a bad time loads nothing, keeps the text and names the row', async () => {
  const app = await open(PHONE, three());
  const { page } = app;
  await item(page, 'Altre azioni', 'Incolla prenotazioni');
  const text = panel(page).getByRole('textbox');
  const written = 'Rosa;20:00;3\n\nNeri;venti;2\nGialli;25:00;2';
  await text.fill(written);
  await button(panel(page), 'Carica dal testo').click();
  await panel(page)
    .getByRole('alert')
    .getByText('Riga 3: orario «venti» non valido (e un’altra riga).', { exact: true })
    .waitFor();
  assert.equal(await page.locator('dialog.confirm').count(), 0);
  assert.equal(await text.inputValue(), written);
  assert.deepEqual(
    (await state(page)).res.map((r) => r.n),
    ['Verdi', 'Bassi', 'Alti'],
  );
  await finish(app);
});

test('a time pasted as 20.30 is saved as 20:30', async () => {
  const app = await open(PHONE, three());
  const { page } = app;
  await item(page, 'Altre azioni', 'Incolla prenotazioni');
  await panel(page).getByRole('textbox').fill('Rosa;20.30;3');
  await button(panel(page), 'Carica dal testo').click();
  await answer(page, 'Sostituisci');
  assert.deepEqual(await times(page), ['20:30']);
  assert.equal((await state(page)).res[0].t, '20:30');
  await finish(app);
});

test('list from the plan and random example ask first', async () => {
  const app = await open(PHONE, three());
  const { page } = app;
  await item(page, 'Altre azioni', 'Elenco dai tavoli in pianta');
  await answer(page, 'Annulla');
  assert.equal((await state(page)).res.length, 3);
  await item(page, 'Altre azioni', 'Elenco dai tavoli in pianta');
  await answer(page, 'Sostituisci');
  assert.equal((await state(page)).res.length, 2);

  await item(page, 'Altre azioni', 'Genera un esempio');
  const example = panel(page);
  await example.getByLabel('Gruppi', { exact: true }).fill('5');
  await example.getByLabel('Arrivi').selectOption('continuo');
  await example.getByLabel('% coppie').fill('100');
  for (const label of ['% gruppi da 3 o 4', '% gruppi da 5 a 8', '% gruppi da 9 a 16']) {
    await example.getByLabel(label).fill('0');
  }
  await example.getByLabel('Variante casuale').fill('3');
  await button(example, 'Genera e sostituisci').click();
  await answer(page, 'Sostituisci');
  const now = await state(page);
  assert.deepEqual(now.gen, { n: 5, mode: 'continuo', m: [100, 0, 0, 0], seed: 3 });
  assert.deepEqual(
    now.res.map((r) => r.p),
    [2, 2, 2, 2, 2],
  );
  await finish(app);
});

test('"Annulla" after a new list asks only if the list changed since', async () => {
  const app = await open(PHONE, three());
  const { page } = app;
  const paste = async () => {
    await page.getByRole('tab', { name: 'Prenotazioni', exact: true }).click();
    await item(page, 'Altre azioni', 'Incolla prenotazioni');
    await panel(page).getByRole('textbox').fill('Rosa;20:00;3');
    await button(panel(page), 'Carica dal testo').click();
    await answer(page, 'Sostituisci');
    await panel(page).waitFor({ state: 'detached' });
  };
  const undo = async () => {
    await page.getByRole('tab', { name: 'Pianta', exact: true }).click();
    await button(page, 'Annulla').click();
  };
  const question = page.locator('dialog.confirm');

  await paste();
  await undo();
  assert.equal(await question.count(), 0);
  assert.equal((await state(page)).res.length, 3);

  await paste();
  // A change that is no step of its own: a group added.
  await button(section(page), 'Aggiungi').click();
  await button(panel(page), 'Chiudi').click();
  await panel(page).waitFor({ state: 'detached' });
  await undo();
  assert.equal(await question.getByRole('heading').textContent(), 'Torni all’elenco di prima?');
  assert.ok(await question.getByText('Le modifiche alle prenotazioni fatte dopo si perdono.').isVisible());
  // The back button of Android answers no.
  assert.equal(await page.evaluate(() => window.appBack()), true);
  await question.waitFor({ state: 'detached' });
  assert.equal((await state(page)).res.length, 2);
  await button(page, 'Annulla').click();
  await answer(page, 'Torna indietro');
  assert.equal((await state(page)).res.length, 3);
  await finish(app);
});

test('with no tables the list cannot come from the plan', async () => {
  const app = await open(PHONE, { tables: [], res: three().res });
  const { page } = app;
  await button(section(page), 'Altre azioni').click();
  assert.equal(await page.getByRole('menuitem', { name: 'Elenco dai tavoli in pianta' }).isDisabled(), true);
  await finish(app);
});

test('"Disponi i tavoli" goes to Pianta and arranges', async () => {
  const app = await open(PHONE, { tables: [], res: three().res, sim: { stock: 30 } });
  const { page } = app;
  await button(section(page), 'Disponi i tavoli').click();
  // The section changes when the calculation is over, which may be after the click returns.
  await idle(page);
  assert.equal(await page.getByRole('tab', { name: 'Pianta' }).getAttribute('aria-selected'), 'true');
  assert.equal((await state(page)).tables.length, 3);
  await finish(app);
});

test('with no reservations the list offers the three ways to start', async () => {
  const app = await open(PHONE, { tables: three().tables, res: [] });
  const { page } = app;
  const list = section(page).locator('.bookings-list');
  assert.deepEqual(
    (await list.getByRole('button').allInnerTexts()).map((t) => t.trim()),
    ['Aggiungi una prenotazione', 'Incolla prenotazioni', 'Elenco dai tavoli in pianta'],
  );
  assert.equal(await button(section(page), 'Disponi i tavoli').isDisabled(), true);
  // Nothing to replace, so nothing is asked.
  await button(list, 'Elenco dai tavoli in pianta').click();
  assert.equal((await state(page)).res.length, 2);
  await finish(app);
});

test('with the keyboard open the field being written stays in sight', async () => {
  const app = await open(PHONE, three());
  const { page } = app;
  await row(page, 'Verdi').click();
  const time = panel(page).getByLabel('Ora di arrivo');
  for (const field of [panel(page).getByRole('textbox', { name: 'Nome' }), time]) {
    await page.setViewportSize(PHONE.viewport);
    await field.focus();
    await page.setViewportSize({ width: 412, height: 420 });
    await page.evaluate(() => new Promise((done) => setTimeout(done, 100)));
    const seen = await field.evaluate((e) => {
      const box = e.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return box.top >= 0 && box.bottom <= innerHeight && hit === e;
    });
    assert.equal(seen, true);
  }
  await finish(app);
});

test('the frame of the focused name has its own room, on a phone and on a tablet', async () => {
  for (const size of [PHONE, TABLET]) {
    const app = await open(size, three());
    const { page } = app;
    await row(page, 'Verdi').click();
    const name = panel(page).getByRole('textbox', { name: 'Nome' });
    await name.focus();
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.animationName !== 'problem-pulse')
          .map((a) => a.finished),
      ),
    );
    const room = await name.evaluate((e) => {
      const style = getComputedStyle(e);
      const out = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
      const box = e.getBoundingClientRect();
      const sheet = e.closest('.panel').getBoundingClientRect();
      // The handle of a phone sheet is over the name.
      const handle = e.closest('.panel').querySelector('.panel-handle').getBoundingClientRect();
      return {
        outline: style.outlineStyle,
        below: e.closest('.panel-title').querySelector('p').getBoundingClientRect().top - (box.bottom + out),
        above: box.top - out - (handle.height ? handle.bottom : sheet.top),
        height: box.height,
      };
    });
    assert.notEqual(room.outline, 'none');
    assert.ok(room.below >= 0, `the frame cuts the line under the name by ${-room.below} px`);
    assert.ok(room.above >= 0, `the frame covers the handle by ${-room.above} px`);
    assert.ok(room.height >= 44);
    await finish(app);
  }
});

test('the heading of a group is laid out as in the card of its table, and its name is 44 px to the finger', async () => {
  const data = three();
  // As many as the places of its table: the line under the name is the same in both.
  data.res[0].p = 6;
  for (const size of [PHONE, TABLET]) {
    const app = await open(size, data);
    const { page } = app;
    const heading = async () => {
      await page.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((a) => a.animationName !== 'problem-pulse')
            .map((a) => a.finished),
        ),
      );
      return panel(page).evaluate((e) => {
        const top = e.getBoundingClientRect().top;
        const place = (selector) => {
          const box = e.querySelector(selector).getBoundingClientRect();
          return { x: box.x, middle: box.y + box.height / 2 - top };
        };
        const name = e.querySelector('h2 input') ?? e.querySelector('h2');
        const style = getComputedStyle(name);
        const box = name.getBoundingClientRect();
        const left = parseFloat(style.paddingLeft);
        return {
          badge: place('.badge'),
          name: { x: box.x + left, middle: box.y + box.height / 2 - top },
          room: { width: box.width - left - parseFloat(style.paddingRight) },
          line: place('.panel-title p'),
          close: place('.panel-head .round'),
        };
      });
    };
    await row(page, 'Verdi').click();
    const here = await heading();
    const name = panel(page).getByRole('textbox', { name: 'Nome' });
    const touched = await name.evaluate((e) => {
      const box = e.getBoundingClientRect();
      const x = box.x + box.width / 2;
      const middle = box.y + box.height / 2;
      return [middle - 21.5, middle + 21.5].every((y) => document.elementFromPoint(x, y) === e);
    });
    assert.equal(touched, true);
    await button(panel(page), 'Vedi in pianta').click();
    await name.waitFor({ state: 'detached' });
    const plan = await heading();
    for (const part of ['badge', 'name', 'room', 'line', 'close']) {
      for (const [key, value] of Object.entries(plan[part])) {
        assert.ok(Math.abs(here[part][key] - value) < 0.5, `${part} ${key}: ${here[part][key]}, in Pianta ${value}`);
      }
    }
    await finish(app);
  }
});

test('a name of 80 characters pushes nothing off screen', async () => {
  const long = 'Associazione dei pescatori della laguna di sopra e di sotto, con familiari tutti';
  const data = three();
  data.res[0].n = long.slice(0, 80);
  for (const viewport of [
    { width: 360, height: 740 },
    { width: 1280, height: 800 },
  ]) {
    const app = await open({ ...PHONE, viewport }, data);
    const { page } = app;
    const item = rows(page).filter({ hasText: 'Associazione' });
    const box = await item.locator('strong').boundingBox();
    assert.ok(box.x + box.width <= viewport.width);
    await item.click();
    const close = await button(panel(page), 'Chiudi').boundingBox();
    assert.ok(close.x + close.width <= viewport.width);
    await finish(app);
  }
});

test('on a tablet, two columns, and the arrivals on the right until a group is touched', async () => {
  const app = await open(TABLET);
  const { page } = app;
  const columns = section(page).locator('.bookings-column');
  assert.equal(await columns.count(), 2);
  const [left, right] = [await columns.nth(0).boundingBox(), await columns.nth(1).boundingBox()];
  assert.ok(left.x + left.width < right.x);
  const totals = section(page).getByRole('heading', { name: 'Arrivi' });
  assert.equal(await totals.isVisible(), true);
  await rows(page).first().click();
  assert.equal(await totals.count(), 0);
  assert.ok((await panel(page).boundingBox()).x > right.x + right.width - 1);
  await finish(app);
});

test('on a tablet the arrivals are the same panel as the options that take their place', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const app = await open({ ...TABLET, device: { ...TABLET.device, colorScheme } }, three());
    const { page } = app;
    const look = (panel) =>
      panel.evaluate((e) => {
        const styles = (element, names) => names.map((name) => `${name}: ${getComputedStyle(element)[name]}`);
        const { x, y, width } = e.getBoundingClientRect();
        const text = ['fontSize', 'fontWeight', 'color'];
        return {
          place: { x, y, width },
          glass: styles(e, ['backgroundImage', 'boxShadow', 'borderRadius', 'padding']),
          // The filter has the size of its panel in its name.
          blurred: getComputedStyle(e).backdropFilter !== 'none',
          title: styles(e.querySelector('h2'), text),
          card: styles(e.querySelector('.card'), ['backgroundColor', 'borderRadius', 'padding', 'margin']),
          line: styles(e.querySelector('.card > * + *'), ['borderTop']),
          row: styles(e.querySelector('.row'), [...text, 'minHeight', 'padding']),
        };
      });
    const arrivals = section(page).getByRole('region', { name: 'Arrivi', exact: true });
    const found = await look(arrivals);
    assert.equal(found.blurred, true);
    await button(section(page), 'Opzioni per disporre').click();
    assert.deepEqual(found, await look(panel(page)));
    assert.equal(await arrivals.count(), 0);
    await finish(app);
  }
});

test('after "Elimina" the focus goes to the next row, then to "Aggiungi"', async () => {
  const app = await open(PHONE, three());
  const { page } = app;
  const focused = (locator) => locator.evaluate((e) => e === document.activeElement);
  const remove = async (name) => {
    await row(page, name).click();
    await button(panel(page), 'Elimina').click();
    await answer(page, 'Elimina');
    await panel(page).waitFor({ state: 'detached' });
    await page.evaluate(() => new Promise((done) => setTimeout(done, 100)));
  };
  // Shown as Bassi, Verdi, Alti.
  await remove('Verdi');
  assert.equal(await focused(row(page, 'Alti')), true, 'the next one');
  await remove('Alti');
  assert.equal(await focused(row(page, 'Bassi')), true, 'the one before the last');
  await remove('Bassi');
  assert.equal(await focused(button(section(page), 'Aggiungi')), true);
  await finish(app);
});

test('on a phone 360 x 740 the panel fields are 44 px high and its two buttons are whole', async () => {
  const app = await open({ ...PHONE, viewport: { width: 360, height: 740 } }, three());
  const { page } = app;
  await row(page, 'Verdi').click();
  for (const field of [
    panel(page).getByLabel('Ora di arrivo'),
    panel(page).getByRole('combobox', { name: 'Sala' }),
    panel(page).getByRole('combobox', { name: 'Capotavola' }),
  ]) {
    assert.ok((await field.boundingBox()).height >= 44);
  }
  // Without scrolling, and once the sheet is in place.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.animationName !== 'problem-pulse')
        .map((a) => a.finished),
    ),
  );
  for (const name of ['Vedi in pianta', 'Elimina']) {
    const whole = await button(panel(page), name).evaluate((e) => {
      const box = e.getBoundingClientRect();
      const body = e.closest('.panel-body').getBoundingClientRect();
      const sheet = e.closest('.panel').getBoundingClientRect();
      return box.bottom <= Math.min(body.bottom, sheet.bottom, innerHeight) + 0.5;
    });
    assert.equal(whole, true, name);
  }
  await finish(app);
});

const timeHeadings = (page) => section(page).locator('.bookings-time h2').allTextContents();
const evening = (n) => ({
  tables: [],
  res: Array.from({ length: n }, (_, i) => booking(i + 1, `G${i + 1}`, '20:30', 2)),
  nid: n + 1,
});

test('on a tablet a long time goes on in the second column, in time order', async () => {
  const app = await open(TABLET, evening(30));
  const { page } = app;
  const columns = section(page).locator('.bookings-column');
  const inColumn = async (i) => (await columns.nth(i).locator('.booking-row b').allTextContents()).map(String);
  const focused = (locator) => locator.evaluate((e) => e === document.activeElement);
  const later = () => page.evaluate(() => new Promise((done) => setTimeout(done, 100)));
  assert.deepEqual(await timeHeadings(page), ['20:30', '20:30, segue']);
  assert.equal(await section(page).locator('.bookings-time span').count(), 1);
  assert.deepEqual(
    [...(await inColumn(0)), ...(await inColumn(1))],
    evening(30).res.map((r) => r.n),
  );
  const first = await inColumn(0);
  const last = first.at(-1);
  const next = (await inColumn(1))[0];

  // Tab goes on from the bottom of the first column to the top of the second.
  await row(page, last).focus();
  await page.keyboard.press('Tab');
  assert.equal(await focused(row(page, next)), true);

  // Opening a group does not move the list; closing gives the focus back.
  const scroll = section(page).locator('.bookings-list');
  await scroll.evaluate((e) => (e.scrollTop = 40));
  await row(page, next).evaluate((e) => e.click());
  await panel(page).waitFor();
  await later();
  assert.equal(await scroll.evaluate((e) => e.scrollTop), 40);
  assert.deepEqual(await inColumn(0), first);
  await button(panel(page), 'Chiudi').click();
  await later();
  assert.equal(await focused(row(page, next)), true);

  // The row after the removed one is in the other column, and may change column.
  await row(page, last).click();
  await button(panel(page), 'Elimina').click();
  await answer(page, 'Elimina');
  await later();
  assert.equal(await focused(row(page, next)), true);
  await finish(app);
});

test('on a tablet "Aggiungi" scrolls to the new group, and focus returns after columns change', async () => {
  const app = await open(TABLET, evening(30));
  const { page } = app;
  const scroll = section(page).locator('.bookings-list');
  await scroll.evaluate((e) => (e.scrollTop = e.scrollHeight));
  await button(section(page), 'Aggiungi').click();
  await panel(page).waitFor();
  await page.waitForFunction(() => {
    const row = document.querySelector('[aria-current="true"]').getBoundingClientRect();
    const list = document.querySelector('.bookings-list').getBoundingClientRect();
    return row.top >= list.top && row.bottom <= list.bottom;
  });
  await button(panel(page), 'Chiudi').click();
  assert.equal(await row(page, 'Nuova').evaluate((e) => e === document.activeElement), true);
  await finish(app);
});

test('a few groups at one time stay in one column; a phone never splits', async () => {
  for (const [size, n] of [
    [TABLET, 5],
    [PHONE, 17],
  ]) {
    const app = await open(size, evening(n));
    const { page } = app;
    assert.deepEqual(await timeHeadings(page), ['20:30']);
    assert.equal(await section(page).locator('.bookings-column .booking-row').count(), n);
    assert.equal(await section(page).locator('.bookings-column:has(.booking-row)').count(), 1);
    await finish(app);
  }
});

test('a count is in the storage as soon as the button is pressed', async () => {
  const app = await open(PHONE, three());
  const { page } = app;
  await row(page, 'Verdi').click();
  const p = await button(panel(page), 'Una persona in più').evaluate((e) => {
    const read = () => JSON.parse(localStorage.getItem('simSale2')).res[0].p;
    e.click();
    return new Promise((done) =>
      setTimeout(() => {
        e.click();
        done(read());
      }, 20),
    );
  });
  assert.equal(p, 6);
  await finish(app);
});

test('old times are read at the start; a group whose time cannot be read says so, last', async () => {
  const data = three();
  data.res = [booking(1, 'Verdi', 'alle 9', 4), booking(2, 'Bassi', '19h30', 2), booking(3, 'Alti', '21.00', 6)];
  const app = await open(PHONE, data);
  const { page } = app;
  assert.deepEqual(await times(page), ['19:30', '21:00', 'alle 9']);
  assert.deepEqual(await names(page), ['Bassi', 'Alti', 'Verdi']);
  await row(page, 'Verdi').getByText('orario non valido', { exact: true }).waitFor();
  await row(page, 'Alti')
    .getByText(/fino alle 23:00/)
    .waitFor();
  assert.equal(await section(page).getByText(/NaN/).count(), 0);
  await finish(app);
});

test('"Vedi in pianta" brings the room into view, wherever the plan was left', async () => {
  const data = three();
  data.tables = [table(150, { p: 1, y: 200 })];
  const app = await openApp(browser, {
    ...PHONE,
    init: [(s) => localStorage.setItem('simSale2', s), JSON.stringify(data)],
  });
  const { page } = app;
  await button(page, 'Saletta 6').click();
  const touch = await fingers(page);
  for (let i = 0; i < 3; i++) await touch.drag({ x: 380, y: 450 }, { x: 20, y: 450 });
  await page.getByRole('tab', { name: 'Prenotazioni', exact: true }).click();
  await row(page, 'Verdi').click();
  await button(panel(page), 'Vedi in pianta').click();
  await button(panel(page), 'Chiudi').click();
  await page.waitForFunction(() => document.getAnimations().every((a) => a.animationName === 'problem-pulse'));
  const box = await page.locator('[data-table="S1"] .top').boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= PHONE.viewport.width, JSON.stringify(box));
  await finish(app);
});

test('a group without a table has the red triangle, in the list and in its card', async () => {
  for (const [data, without] of [
    [three(), ['Bassi', 'Alti']],
    [{ ...three(), tables: [] }, ['Bassi', 'Verdi', 'Alti']],
  ]) {
    const app = await open(PHONE, data);
    const { page } = app;
    for (const name of await names(page)) {
      const mark = row(page, name).locator('.booking-mark');
      assert.equal(await mark.locator('.lucide-triangle-alert').count(), without.includes(name) ? 1 : 0, name);
      if (without.includes(name)) assert.match(await mark.textContent(), /senza posto|da disporre/);
    }
    await row(page, 'Alti').click();
    assert.equal(await panel(page).locator('.booking-badge .lucide-triangle-alert').count(), 1);
    await finish(app);
  }
});

const SMALL = { viewport: { width: 960, height: 600 }, device: TABLET.device };
const NARROW = { viewport: { width: 360, height: 740 }, device: PHONE.device };
/** Enough groups to scroll, with the first one still without a table. */
const many = () => ({
  tables: [],
  res: Array.from({ length: 30 }, (_, i) => booking(i + 1, 'Gruppo ' + (i + 1), '20:00', 2)),
  nid: 31,
});
const large = (page) => page.addStyleTag({ content: 'html { font-size: 130% }' });
const rect = (locator) => locator.evaluate((e) => e.getBoundingClientRect().toJSON());

test('the title, the time and the table mark of the list start from one place', async () => {
  for (const size of [PHONE, NARROW]) {
    const app = await open(size, three());
    const { page } = app;
    const starts = await Promise.all(
      ['.bookings-title h1', '.bookings-time h2', '.booking-mark'].map(
        async (s) => (await rect(section(page).locator(s).first())).x,
      ),
    );
    assert.equal(new Set(starts).size, 1, `${starts}`);
    await finish(app);
  }
});

test('on a tablet the list ends on the edge of the buttons over it', async () => {
  for (const size of [TABLET, SMALL]) {
    const app = await open(size, many());
    const { page } = app;
    const card = await rect(section(page).locator('.bookings-card').last());
    const split = await rect(section(page).locator('.bookings-actions .split'));
    assert.equal(card.right, split.right);
    await finish(app);
  }
});

test('on a phone the list is gone before the two buttons, on one line or two', async () => {
  for (const [size, big] of [
    [PHONE, false],
    [NARROW, true],
  ]) {
    const app = await open(size, many());
    const { page } = app;
    if (big) await large(page);
    const list = section(page).locator('.bookings-list');
    const over = async () => {
      const top = Math.min(
        ...(await section(page)
          .locator('.bookings-actions button')
          .evaluateAll((all) => all.map((e) => e.getBoundingClientRect().top))),
      );
      const gone = await list.evaluate((e) => {
        const probe = document.createElement('div');
        probe.style.cssText = 'position:absolute;height:var(--gone)';
        e.append(probe);
        const height = probe.getBoundingClientRect().height;
        probe.remove();
        return e.getBoundingClientRect().bottom - height;
      });
      return gone <= top + 0.5;
    };
    await page.waitForFunction(() => document.querySelector('.bookings').style.getPropertyValue('--actions'));
    assert.equal(await over(), true, `${size.viewport.width} ${big}`);
    await finish(app);
  }
});

test('on a tablet a chosen row under the bar is brought over it', async () => {
  const app = await open(TABLET, many());
  const { page } = app;
  const bar = await rect(page.locator('.tabbar'));
  const all = section(page).locator('.bookings-column').first().locator('.booking-row');
  const under = await all.evaluateAll(
    (rows, top) => rows.findIndex((r) => r.getBoundingClientRect().bottom > top),
    bar.y,
  );
  await all.nth(under).evaluate((e) => e.click());
  await panel(page).waitFor();
  await page.waitForFunction(
    ([at, top]) =>
      document.querySelector('.bookings-column').querySelectorAll('.booking-row')[at].getBoundingClientRect().bottom <=
      top,
    [under, bar.y],
  );
  await finish(app);
});

test('in the card of a booking no label is run over, and the names of the shapes are on one line', async () => {
  for (const [size, big] of [
    [SMALL, false],
    [SMALL, true],
    [NARROW, true],
  ]) {
    const app = await open(size, three());
    const { page } = app;
    if (big) await large(page);
    await row(page, 'Verdi').click();
    const crossed = await panel(page)
      .locator('.booking-content .row')
      .evaluateAll((all) =>
        all.flatMap((line) => {
          const range = document.createRange();
          range.selectNodeContents(line.querySelector('.stepper-name'));
          const words = range.getBoundingClientRect();
          const control = line.querySelector('.stepper, .booking-select, .pill').getBoundingClientRect();
          return words.right > control.left && words.bottom > control.top && words.top < control.bottom
            ? [line.textContent]
            : [];
        }),
      );
    assert.deepEqual(crossed, []);
    const names = await panel(page)
      .locator('.segmented button > span:last-child')
      .evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().top)));
    assert.equal(new Set(names).size, 1, `${names}`);
    // "Come impostato" beside its label: a small tablet, and a narrow phone with large text.
    const head = await rect(panel(page).getByRole('combobox', { name: 'Capotavola' }));
    const label = await rect(panel(page).getByText('Capotavola', { exact: true }));
    if (!big || size === NARROW) assert.ok(head.top < label.bottom && head.left > label.left, `${size.viewport.width}`);
    await finish(app);
  }
});

test('the numbers of a card weigh as in the lists, and its time ends as far from the edge as they do', async () => {
  const app = await open(PHONE, three());
  const { page } = app;
  await row(page, 'Verdi').click();
  const weights = await panel(page)
    .locator('.card .stepper b')
    .evaluateAll((all) => all.map((e) => getComputedStyle(e).fontWeight));
  assert.deepEqual([...new Set(weights)], ['700']);
  const field = panel(page).getByRole('textbox', { name: 'Nome' });
  assert.notEqual(await field.evaluate((e) => getComputedStyle(e, '::selection').backgroundColor), 'rgba(0, 0, 0, 0)');
  const time = panel(page).locator('input[type="time"]');
  const pill = panel(page).locator('.pill:has(input[type="time"])');
  assert.equal((await rect(pill)).right - (await rect(time)).right, 12);
  await finish(app);
});
