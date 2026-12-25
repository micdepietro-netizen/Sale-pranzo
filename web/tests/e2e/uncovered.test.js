// What a person relies on and no other test ran: the app that updates itself,
// the party with the doors open, who has gone, the menus and pages of
// Prenotazioni, and the notices kept from last time.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';
import sharing from './sharing.cjs';
import timed from './timed.cjs';

const { launch, openApp, idle } = browserHelpers;
const { buildServer, startServer } = serverHelpers;
const { button, saved, tab } = sharing;
const { PHONE, TABLET, timedState, openTimed } = timed;

let browser;
let server;
before(async () => {
  server = await startServer(buildServer());
  browser = await launch();
});
after(async () => {
  await browser.close();
  await server.stop();
});

const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });
const notice = (page) => page.locator('.notice p');
const shows = (page, pattern) => notice(page).filter({ hasText: pattern }).waitFor({ timeout: 10000 });
const calls = (page) => page.evaluate(() => window.__calls);
const tell = (page, update) => page.evaluate((u) => (window.__update = u), update);

async function end({ errors, context }) {
  assert.deepEqual(errors, []);
  await context.close();
}

/** An app that updates itself; its copy has the data format given. */
function bridge({ format, state = { state: 'idle' } }) {
  window.__calls = [];
  window.__update = state;
  window.AndroidApp = {
    config: () => null,
    canUpdate: () => true,
    dataFormat: () => format,
    updateApp: () => {
      window.__calls.push('updateApp');
      window.__update = { state: 'downloading', percent: 40 };
    },
    updateState: () => JSON.stringify(window.__update),
    allowInstall: () => window.__calls.push('allowInstall'),
    cancelUpdate: () => window.__calls.push('cancelUpdate'),
    print: () => {},
  };
}

test('an app behind the page offers the new one and tells how the update goes', async () => {
  const app = await openApp(browser, { init: [bridge, { format: 1 }] });
  const { page } = app;
  const offer = dialog(page, 'Aggiorna l’app');
  await button(offer, 'Aggiorna').click();
  await shows(page, /40%/);
  await tell(page, { state: 'checking' });
  await shows(page, /Controllo il file/);
  await tell(page, { state: 'confirm' });
  await shows(page, /Conferma.*finestra/);
  await tell(page, { state: 'installing' });
  await shows(page, /Installo/);
  await tell(page, { state: 'idle' });
  await notice(page)
    .filter({ hasText: /Installo/ })
    .waitFor({ state: 'hidden' });

  // The row of Altro asks again, and "Annulla" starts nothing.
  await tab(page, 'Altro');
  await button(page, 'Aggiorna l’app').click();
  await button(offer, 'Annulla').click();
  assert.deepEqual(await calls(page), ['updateApp']);
  await end(app);
});

test('a failed update can be tried again, and the permission given or refused', async () => {
  const app = await openApp(browser, { init: [bridge, { format: 1 }] });
  const { page } = app;
  await button(dialog(page, 'Aggiorna l’app'), 'Aggiorna').click();
  await shows(page, /40%/);
  await tell(page, { state: 'failed', message: 'File rovinato' });
  const failed = dialog(page, 'Aggiornamento non riuscito');
  await failed.getByText('File rovinato').waitFor();
  await button(failed, 'Riprova').click();
  await shows(page, /40%/);
  assert.deepEqual(await calls(page), ['updateApp', 'updateApp']);

  const permission = dialog(page, 'Permesso per installare');
  await tell(page, { state: 'permission' });
  await button(permission, 'Apri impostazioni').click();
  // Asked once while the person is in the settings.
  await page.waitForTimeout(1200);
  assert.equal(await permission.count(), 0);
  await tell(page, { state: 'downloading', percent: 70 });
  await shows(page, /70%/);
  await tell(page, { state: 'permission' });
  await button(permission, 'Annulla').click();
  await notice(page).filter({ hasText: /70%/ }).waitFor({ state: 'hidden' });
  assert.deepEqual(await calls(page), ['updateApp', 'updateApp', 'allowInstall', 'cancelUpdate']);
  await end(app);
});

test('a page opened during an update goes on telling it', async () => {
  const app = await openApp(browser, { init: [bridge, { format: 2, state: { state: 'downloading', percent: 55 } }] });
  await shows(app.page, /55%/);
  await tell(app.page, { state: 'idle' });
  await notice(app.page).filter({ hasText: /55%/ }).waitFor({ state: 'hidden' });
  assert.deepEqual(await calls(app.page), []);
  await end(app);
});

test('v3.0.1 is offered the new app, which the browser of the device downloads', async () => {
  const asked = [];
  const app = await openApp(browser, {
    url: server.url + '/app',
    init: () => (window.AndroidApp = { config: () => null, appVersion: () => 'Versione 3.0.1', print: () => {} }),
    routes: (page) =>
      page.route('**/simulatore-sale.apk', (route) => {
        asked.push(route.request().url());
        return route.fulfill({ status: 204 });
      }),
  });
  const { page } = app;
  await button(dialog(page, 'Aggiorna l’app'), 'Scarica').click();
  await page.waitForTimeout(500);
  assert.equal(asked.length, 1);
  assert.match(asked[0], /\/simulatore-sale\.apk$/);
  await tab(page, 'Altro');
  await button(page, 'Aggiorna l’app').waitFor();
  await end(app);
});

test('"Festa" with the doors open forgets the times of moves that no longer exist', async () => {
  const state = await timedState(browser);
  state.p = { ...state.p, doors: true };
  const table = (id, x, y, more) => ({ id, x, y, k: 1, h: [1, 1], p: null, ...more });
  state.res = [];
  state.tables = [
    // Its modules go to Quadrata at 21:40, and others come from there at 21:00.
    table('leaves', 1650, 520, { e: 1300 }),
    table('gets', 1650, 680, { s: 1300 }),
    table('comes', 1990, 520, { s: 1260, done: true }),
    table('gives', 1990, 680, { e: 1260 }),
  ];
  const app = await openTimed(browser, { ...TABLET, state });
  const { page } = app;
  await page
    .getByRole('region', { name: 'Come disporli' })
    .getByRole('button', { name: /^Festa/ })
    .click();
  await button(page.locator('dialog.confirm'), 'Sostituisci').click();
  await idle(page);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('simSale2')).p.party);
  const tables = (await saved(page)).tables;
  const of = (id) => tables.find((t) => t.id === id);
  assert.equal(of('gets'), undefined, 'the tables of Quadrata are replaced');
  assert.equal(of('leaves').e, undefined);
  assert.equal(of('comes').s, undefined);
  assert.equal(of('comes').done, undefined);
  await end(app);
});

test('"Andato via" frees the table, and "È ancora qui" takes it back', async () => {
  const app = await openTimed(browser, PHONE);
  const { page } = app;
  await tab(page, 'Prenotazioni');
  await page.getByRole('tabpanel', { name: 'Prenotazioni' }).getByText('Riva', { exact: true }).click();
  const sheet = page.getByRole('dialog');
  const riva = async () => (await saved(page)).res.find((r) => r.n === 'Riva');
  await button(sheet, 'Andato via').click();
  await button(sheet, 'È ancora qui').waitFor();
  assert.equal((await riva()).left, 21 * 60 + 10);
  await button(sheet, 'È ancora qui').click();
  await button(sheet, 'Andato via').waitFor();
  assert.equal((await riva()).left, undefined);
  await end(app);
});

test('the menus of Prenotazioni go with the keys, and its pages close with Escape', async () => {
  const app = await openApp(browser, {
    init: () =>
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: () => Promise.reject(new Error('refused')) },
      }),
  });
  const { page } = app;
  await tab(page, 'Prenotazioni');
  const before = (await saved(page)).res;
  const focused = () => page.evaluate(() => document.activeElement.textContent);
  await button(page, 'Ordina').click();
  const items = await page.getByRole('menu').getByRole('menuitemradio').allTextContents();
  await page.keyboard.press('End');
  assert.equal(await focused(), items.at(-1));
  await page.keyboard.press('ArrowDown');
  assert.equal(await focused(), items[0]);
  await page.keyboard.press('ArrowUp');
  assert.equal(await focused(), items.at(-1));
  await page.keyboard.press('Home');
  assert.equal(await focused(), items[0]);
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('menu').count(), 0);
  await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'Ordina');

  const choose = async (name) => {
    await button(page, 'Altre azioni').click();
    await page.getByRole('menuitem', { name }).click();
  };
  // The clipboard is refused: the text is there to be copied by hand.
  await choose('Copia come testo');
  const text = dialog(page, 'Copia come testo');
  await button(text, 'Copia').click();
  await text
    .getByRole('alert')
    .filter({ hasText: /a mano/ })
    .waitFor();
  const [start, stop, length] = await text
    .getByRole('textbox')
    .evaluate((e) => [e.selectionStart, e.selectionEnd, e.value.length]);
  assert.deepEqual([start, stop], [0, length]);
  await page.keyboard.press('Escape');
  await text.waitFor({ state: 'detached' });

  await choose('Genera un esempio');
  const example = dialog(page, 'Genera un esempio');
  await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'Indietro');
  await page.keyboard.press('Escape');
  await example.waitFor({ state: 'detached' });
  assert.deepEqual((await saved(page)).res, before);
  await end(app);
});

test('a calendar that does not open leaves the date field usable', async () => {
  const app = await openApp(browser, {
    init: () =>
      (HTMLInputElement.prototype.showPicker = () => {
        throw new Error('NotAllowedError');
      }),
  });
  const { page } = app;
  await sharing.evenings(page);
  await page.getByRole('button', { name: /Nuova serata/ }).click();
  const card = page.getByRole('form', { name: 'Nuova serata' });
  const date = card.getByLabel('Data', { exact: true });
  await date.click();
  await date.fill('2026-12-31');
  assert.equal(await card.getByRole('textbox', { name: 'Nome' }).inputValue(), '31/12');
  await end(app);
});

test('a group on the same table in two turns of its stay has one bar', async () => {
  const state = await timedState(browser);
  const own = state.tables.filter((t) => t.p === 1);
  state.tables = state.tables.flatMap((t) =>
    t.p === 1
      ? [
          { ...t, e: 1200 },
          { ...t, id: t.id + 'b', s: 1200 },
        ]
      : [t],
  );
  const app = await openTimed(browser, { ...TABLET, state });
  const { page } = app;
  await tab(page, 'Serata');
  await page.locator('.times .bar').first().waitFor();
  const bars = await page.locator('.times .bar').filter({ hasText: 'Riva' }).count();
  assert.equal(bars, own.length);
  await end(app);
});

test('the notices not closed come back, those of several evenings joined in one', async () => {
  const kept = [
    { kind: 'over', items: [{ name: 'Q4' }], evening: 'a', id: '1' },
    { kind: 'over', items: [{ name: 'Q5' }], evening: 'b', id: '2' },
    { kind: 'unsent', items: [{ name: 'Q6' }], by: 'Marco', evening: 'a', id: '3' },
    { kind: 'unsent', items: [{ name: 'Q7' }], by: 'Anna', evening: 'b', id: '4' },
  ];
  const app = await openApp(browser, {
    init: [(v) => localStorage.setItem('simSaleServer:notice', v), JSON.stringify(kept)],
  });
  const { page } = app;
  const text = await notice(page).filter({ hasText: 'Q4' }).textContent();
  for (const part of [/Q6 e un altro \(in più serate\)/, /da altri dispositivi/, /Q4 e un altro \(in più serate\)/]) {
    assert.match(text, part);
  }
  await button(page, 'Chiudi l’avviso').click();
  assert.equal(await page.evaluate(() => localStorage.getItem('simSaleServer:notice')), null);
  await end(app);
});

test('"Disponi i tavoli" says when there is nothing to do', async () => {
  const empty = await openApp(browser, {
    init: [(s) => localStorage.setItem('simSale2', s), JSON.stringify({ tables: [], res: [] })],
  });
  await empty.page.locator('.dock .split button').first().click();
  await shows(empty.page, /da disporre/);
  await end(empty);

  // Everybody has a table already.
  const state = await timedState(browser, { date: null });
  state.sim.stock = 60;
  const app = await openApp(browser, {
    init: [(s) => localStorage.setItem('simSale2', s), JSON.stringify(state)],
  });
  const { page } = app;
  const tables = (await saved(page)).tables;
  await page.locator('.dock .split button').first().click();
  await idle(page);
  await shows(page, /Tutti hanno già un tavolo/);
  assert.deepEqual((await saved(page)).tables, tables);
  await end(app);
});
