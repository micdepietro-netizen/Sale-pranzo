// The Android setup page, with a fake Android bridge and the real server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import browserHelpers from '../browser.cjs';
import coverage from '../coverage.cjs';
import serverHelpers from '../server.cjs';
import sharing from './sharing.cjs';
import { CONFIG, browser, build, calls, refusing, server, useServer } from './android.kit.mjs';

const { openApp } = browserHelpers;
const { PIN, startServer } = serverHelpers;
const { at, back, button, choose, connected, evenings, people, row, says, share, tab, until } = sharing;

useServer();

/** Ponte Android finto: config() restituisce stored, le chiamate finiscono in window.__calls. */
function bridge(stored) {
  window.__calls = [];
  window.AndroidApp = {
    config: () => (stored ? JSON.stringify(stored) : null),
    saveConfig: (...a) => window.__calls.push(['saveConfig', ...a]),
    canUpdate: () => true,
    updateApp: () => window.__calls.push(['updateApp']),
    updateState: () => JSON.stringify({ state: 'idle' }),
    closeSettings: () => window.__calls.push(['closeSettings']),
    openSettings: () => window.__calls.push(['openSettings']),
    reloadFromServer: () => window.__calls.push(['reloadFromServer']),
    appVersion: () => 'Versione 3.0',
    print: () => {},
  };
}

async function openConfig(stored) {
  const context = await browser.newContext({ viewport: { width: 400, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(bridge, stored);
  await coverage.start(page);
  await page.goto('file://' + CONFIG);
  return { page, context, errors, close: async () => (await coverage.stop(page), context.close()) };
}

test('the setup page checks the fields, the server and the code before saving', async () => {
  const { page, errors, close } = await openConfig(null);
  assert.equal(await page.textContent('#version'), 'Versione 3.0');
  assert.equal(await page.isVisible('#cancel'), false, 'first setup: nothing to go back to');

  await page.click('#save');
  assert.equal(await page.locator('.err:not(:empty)').count(), 4);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'device');

  await page.fill('#device', 'Tablet sala');
  await page.fill('#name', 'Anna');
  await page.fill('#server', '127.0.0.1:9');
  await page.fill('#pin', PIN);
  await page.click('#save');
  await page.waitForFunction(() => /non risponde/.test(document.getElementById('status').textContent), null, {
    timeout: 20000,
  });

  await page.fill('#server', server.addr);
  await page.fill('#pin', '000000');
  await page.click('#save');
  await page.waitForFunction(() => /Codice sbagliato/.test(document.getElementById('status').textContent));
  assert.deepEqual(await calls(page), []);

  await page.fill('#pin', PIN);
  await page.click('#save');
  await page.waitForFunction(() => /Collegato/.test(document.getElementById('status').textContent));
  assert.deepEqual(await calls(page), [['saveConfig', 'Tablet sala', 'Anna', server.url, PIN]]);
  assert.deepEqual(errors, []);
  await close();
});

test('opened again from the simulator, it shows the current settings and can go back', async () => {
  const { page, errors, close } = await openConfig({ device: 'Tablet', name: 'Anna', server: server.url, pin: PIN });
  assert.equal(await page.inputValue('#server'), server.addr, 'shown without http://');
  assert.equal(await page.inputValue('#name'), 'Anna');
  await page.click('#cancel');
  assert.deepEqual(await calls(page), [['closeSettings']]);
  assert.deepEqual(errors, []);
  await close();
});

test('a broken answer from the app is treated as no settings', async () => {
  const { page, errors, close } = await openConfig(null);
  await page.evaluate(() => (window.AndroidApp.config = () => '{rotto'));
  await page.reload();
  assert.equal(await page.inputValue('#device'), '');
  assert.deepEqual(errors, []);
  await close();
});

test('inside the app the simulator connects by itself, with the app settings', async () => {
  const stored = { device: 'Tablet', name: 'Anna', server: server.url, pin: PIN, client: 'tablet1' };
  const { page, context, errors } = await openApp(browser, { init: [bridge, stored], allow: server.url });
  await tab(page, 'Altro');
  await connected(page);
  await people(page).filter({ hasText: 'Anna · Tablet' }).filter({ hasText: 'tu' }).waitFor();
  // This is the copy inside the app.
  await says(page, /Stai usando la copia del simulatore/);
  await tab(page, 'Pianta');
  await page.getByRole('tabpanel', { name: 'Pianta' }).locator('.evening-state').getByText(/copia/).waitFor();
  await tab(page, 'Altro');
  await button(page, 'Usa la versione del server').click();
  await button(page, 'Impostazioni collegamento').click();
  assert.deepEqual(await calls(page), [['reloadFromServer'], ['openSettings']]);
  assert.equal(await page.getByLabel('Il tuo nome').count(), 0, 'the app has its own setup page');
  assert.deepEqual(errors, []);
  await context.close();
});

test('if the server is off at start, the simulator works alone and connects when it comes back', async () => {
  const spare = await startServer(build);
  await spare.stop();
  const stored = { device: 'Telefono', name: 'Marco', server: spare.url, pin: PIN, client: 'phone1' };
  const { page, context, errors } = await openApp(browser, { init: [bridge, stored], allow: spare.url });
  await tab(page, 'Altro');
  await says(page, /riprovo tra poco/);
  await tab(page, 'Pianta');
  assert.ok((await page.locator('[data-table]').count()) > 0, 'the plan works meanwhile');
  const back = await startServer(build, spare.addr);
  await tab(page, 'Altro');
  await connected(page);
  await back.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

test('closed and opened again without the server: the changes are sent when it is back', async () => {
  let spare = await startServer(build);
  const stored = { device: 'Telefono', name: 'Marco', server: spare.url, pin: PIN, client: 'phone2' };
  const { page, context, errors } = await openApp(browser, { init: [bridge, stored], allow: spare.url });
  await tab(page, 'Altro');
  await connected(page);
  await share(page, 'fuori');
  const start = await at(page, 'Q2');
  await spare.stop();
  await page.reload();
  await tab(page, 'Altro');
  await says(page, /riprovo tra poco/);
  await choose(page, 'Q2');
  await page.keyboard.press('Shift+ArrowRight');
  await until(page, (s, t) => s.tables.find((u) => u.id === t.id).x === t.x + 25, start);
  spare = await startServer(build, spare.addr);
  const x = async () => {
    const r = await fetch(spare.url + '/api/serata?name=fuori', { headers: { 'x-pin': PIN, 'x-format': '2' } });
    return (await r.json()).doc.t[start.id].x;
  };
  for (let i = 0; i < 60 && (await x()) !== start.x + 25; i++) await page.waitForTimeout(500);
  assert.equal(await x(), start.x + 25);
  await until(page, (s, t) => s.tables.find((u) => u.id === t.id).x === t.x + 25, start);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

test('started without the server, another evening opened: it stays, and the changes go out', async () => {
  let spare = await startServer(build);
  const stored = { device: 'Telefono', name: 'Marco', server: spare.url, pin: PIN, client: 'phone3' };
  const { page, context, errors } = await openApp(browser, { init: [bridge, stored], allow: spare.url });
  await tab(page, 'Altro');
  await connected(page);
  await share(page, 'condivisa');
  const start = await at(page, 'Q2');
  await spare.stop();
  // An evening saved on this device, to open while the server is away.
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('simSale2'));
    s.scen.locale = { tables: s.tables.slice(0, 2), res: [], zones: [], savedAt: 1 };
    localStorage.setItem('simSale2', JSON.stringify(s));
  });
  await page.reload();
  await tab(page, 'Altro');
  await says(page, /riprovo tra poco/);
  await choose(page, 'Q2');
  await page.keyboard.press('Shift+ArrowRight');
  await until(page, (s, t) => s.tables.find((u) => u.id === t.id).x === t.x + 25, start);
  await page.keyboard.press('Escape');
  await evenings(page);
  await row(page, 'locale').getByRole('button', { name: 'Apri', exact: true }).click();
  const unsaved = page.getByRole('dialog', { name: 'Aprire «locale»?' });
  await unsaved.getByRole('button', { name: 'Apri' }).click();
  await until(page, (s) => s.name === 'locale' && s.tables.length === 2);
  await back(page);
  spare = await startServer(build, spare.addr);
  await connected(page);
  const x = async () => {
    const r = await fetch(spare.url + '/api/serata?name=condivisa', { headers: { 'x-pin': PIN, 'x-format': '2' } });
    return (await r.json()).doc.t[start.id].x;
  };
  for (let i = 0; i < 60 && (await x()) !== start.x + 25; i++) await page.waitForTimeout(500);
  assert.equal(await x(), start.x + 25);
  const shown = await page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
  assert.deepEqual([shown.name, shown.tables.length], ['locale', 2]);
  assert.equal(await button(page, 'Smetti di modificare insieme').count(), 0);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

test('the app of v3.0.1, showing this page from the server, is offered the new one', async () => {
  const oldBridge = () => {
    window.AndroidApp = { config: () => null, appVersion: () => 'Versione 3.0.1', print: () => {} };
  };
  const { page, context, errors } = await openApp(browser, { url: server.url + '/app', init: oldBridge });
  const message = page.getByRole('dialog', { name: 'Aggiorna l’app' });
  await message.getByRole('button', { name: 'Annulla' }).click();
  await tab(page, 'Altro');
  await says(page, 'C’è un’app nuova da installare.');
  // The sentence does not touch the card below it.
  const hint = await page.getByText('C’è un’app nuova da installare.').boundingBox();
  const row = await button(page, 'Aggiorna l’app').boundingBox();
  assert.ok(row.y - (hint.y + hint.height) >= 8);
  await button(page, 'Aggiorna l’app').click();
  const wanted = page.waitForRequest((r) => r.url().endsWith('/simulatore-sale.apk'));
  await message.getByRole('button', { name: 'Scarica' }).click();
  await wanted;
  assert.deepEqual(errors, []);
  await context.close();
});

test('in a browser the message loads the page again', async () => {
  const { page, context, errors } = await openApp(browser, { url: server.url + '/app' });
  await refusing(page);
  await tab(page, 'Altro');
  await button(page, 'Impostazioni collegamento').click();
  await page.getByLabel('Il tuo nome').fill('Anna');
  await page.getByLabel('Dispositivo').fill('Tablet');
  await page.getByLabel('Codice di accesso').fill(PIN);
  await button(page, 'Collega').click();
  const message = page.getByRole('dialog', { name: 'Versione non aggiornata' });
  await message.getByRole('button', { name: 'Annulla' }).click();
  await tab(page, 'Pianta');
  // As when the server does not answer.
  await says(page, 'Non collegato, invio dopo');
  await tab(page, 'Altro');
  await back(page);
  await button(page, 'Ricarica la pagina').click();
  const loaded = page.waitForEvent('load');
  await message.getByRole('button', { name: 'Ricarica' }).click();
  await loaded;
  assert.deepEqual(errors, []);
  await context.close();
});

test('a connected page with nothing to send learns that it is refused', async () => {
  const spare = await startServer(build);
  const { page, context, errors } = await openApp(browser, { url: spare.url + '/app' });
  await tab(page, 'Altro');
  await button(page, 'Impostazioni collegamento').click();
  await page.getByLabel('Il tuo nome').fill('Anna');
  await page.getByLabel('Dispositivo').fill('Tablet');
  await page.getByLabel('Codice di accesso').fill(PIN);
  await button(page, 'Collega').click();
  await connected(page);
  // A question of the page is open while the server is updated.
  await tab(page, 'Pianta');
  await button(page, 'Svuota la pianta').click();
  const question = page.getByRole('dialog', { name: 'Svuotare la pianta?' });
  await question.waitFor();
  // The server is updated: it restarts and refuses.
  await refusing(page);
  await spare.stop();
  const again = await startServer(build, spare.addr);
  const message = page.getByRole('dialog', { name: 'Versione non aggiornata' });
  await page.waitForTimeout(8000);
  assert.equal(await message.count(), 0, 'the question is answered first');
  await question.getByRole('button', { name: 'Annulla' }).click();
  await message.waitFor({ timeout: 30000 });
  await again.stop();
  assert.deepEqual(errors, []);
  await context.close();
});
