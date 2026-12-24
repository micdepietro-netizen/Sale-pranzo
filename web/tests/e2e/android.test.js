// The Android setup page, with a fake Android bridge and the real server.
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import coverage from '../coverage.cjs';
import serverHelpers from '../server.cjs';
import sharing from './sharing.cjs';

const { APP, launch, openApp } = browserHelpers;
const { PIN, buildServer, startServer } = serverHelpers;
const { at, back, button, choose, connected, evenings, people, row, says, share, tab, until } = sharing;
const CONFIG = path.join(path.dirname(APP), 'config.html');

let browser;
let build;
let server;
before(async () => {
  build = buildServer();
  server = await startServer(build);
  browser = await launch();
});
after(async () => {
  await browser.close();
  await server.stop();
});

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

const calls = (page) => page.evaluate(() => window.__calls);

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

/** The bridge of an app that remembers whether changes are waiting. */
function newBridge(stored) {
  window.__calls = [];
  window.AndroidApp = {
    config: () => JSON.stringify(stored),
    waitingChanges: (yes) => window.__calls.push(['waitingChanges', yes]),
    reloadFromServer: () => window.__calls.push(['reloadFromServer']),
    canUpdate: () => true,
    updateApp: () => window.__calls.push(['updateApp']),
    updateState: () => JSON.stringify({ state: 'idle' }),
    openSettings: () => {},
    print: () => {},
  };
}

const SENDING = 'Invio le modifiche rimaste…';
const wentOn = (page) =>
  page.waitForFunction(() => window.__calls.some(([n]) => n === 'reloadFromServer'), null, { timeout: 20000 });
const stayed = async (page) => assert.ok(!(await calls(page)).some(([n]) => n === 'reloadFromServer'));
const onServer = async (spare, name, path = '') =>
  (
    await (
      await fetch(`${spare.url}/api/serata?name=${name}${path}`, { headers: { 'x-pin': PIN, 'x-format': '2' } })
    ).json()
  ).doc;

/**
 * The app's copy with one change to Q2 of the shared evening not sent: the
 * server is stopped and the app closed. Returns what opens it at the next start.
 */
async function leftWaiting(name, client) {
  const spare = await startServer(build);
  const stored = { device: 'Telefono', name: 'Marco', server: spare.url, pin: PIN, client };
  const { page, context, errors } = await openApp(browser, { init: [newBridge, stored], allow: spare.url });
  await tab(page, 'Altro');
  await connected(page);
  await share(page, name);
  const start = await at(page, 'Q2');
  assert.deepEqual(await calls(page), [['waitingChanges', false]]);
  await spare.stop();
  await tab(page, 'Altro');
  await says(page, /riprovo/);
  await choose(page, 'Q2');
  await page.keyboard.press('Shift+ArrowRight');
  await until(page, (s, t) => s.tables.find((u) => u.id === t.id).x === t.x + 25, start);
  assert.deepEqual(await calls(page), [
    ['waitingChanges', false],
    ['waitingChanges', true],
  ]);
  const url = page.url();
  await page.goto('about:blank');
  const atStart = async () => page.goto(url + '#send', { waitUntil: 'domcontentloaded' });
  return { page, context, errors, spare, start, atStart };
}

test('changes left in the copy: the next start sends them, then goes on to the server', async () => {
  const left = await leftWaiting('rimaste', 'phone4');
  const { page, context, errors, start, atStart } = left;
  const spare = await startServer(build, left.spare.addr);
  // Slow enough for the line to be read.
  await page.route('**/api/ops', (r) => setTimeout(() => r.continue(), 1000));
  await atStart();
  await page.getByText(SENDING).waitFor();
  await wentOn(page);
  assert.equal((await onServer(spare, 'rimaste')).t[start.id].x, start.x + 25);
  // The app is told before it is asked to go on.
  assert.deepEqual(await calls(page), [['waitingChanges', true], ['waitingChanges', false], ['reloadFromServer']]);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a change that cannot be sent: going on waits until its notice is closed', async () => {
  const left = await leftWaiting('conflitto', 'phone5');
  const { page, context, errors, start, atStart } = left;
  const spare = await startServer(build, left.spare.addr);
  const there = (await onServer(spare, 'conflitto')).t[start.id];
  await fetch(spare.url + '/api/ops', {
    method: 'POST',
    headers: { 'x-pin': PIN, 'x-format': '2', 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'conflitto',
      client: 'other',
      by: 'Anna',
      ops: [{ k: 't', id: start.id, v: { ...there, x: there.x - 25 } }],
    }),
  });
  await atStart();
  await says(page, /la tua modifica non è stata inviata/);
  await page.waitForTimeout(1500);
  await stayed(page);
  assert.equal(await page.getByText(SENDING).count(), 0);
  await button(page, 'Chiudi l’avviso').click();
  await wentOn(page);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

/** A change of Anna's on the server to the table that waits here: it cannot be sent. */
async function changedByAnother(spare, name, id) {
  const there = (await onServer(spare, name)).t[id];
  await fetch(spare.url + '/api/ops', {
    method: 'POST',
    headers: { 'x-pin': PIN, 'x-format': '2', 'content-type': 'application/json' },
    body: JSON.stringify({
      name,
      client: 'other',
      by: 'Anna',
      ops: [{ k: 't', id, v: { ...there, x: there.x - 25 } }],
    }),
  });
}

test('a control touched in the copy while it sends: the app stays there', async () => {
  const left = await leftWaiting('usata', 'phone9');
  const { page, context, errors, start, atStart } = left;
  const spare = await startServer(build, left.spare.addr);
  await page.route('**/api/ops', (r) => setTimeout(() => r.continue(), 1000));
  await atStart();
  await page.getByText(SENDING).waitFor();
  await tab(page, 'Altro');
  await page.getByText(SENDING).waitFor({ state: 'detached', timeout: 20000 });
  await page.waitForFunction(() => window.__calls.some((c) => c[1] === false));
  await page.waitForTimeout(1000);
  await stayed(page);
  assert.equal((await onServer(spare, 'usata')).t[start.id].x, start.x + 25);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a change made in the copy: closing the notice does not take the app away', async () => {
  const left = await leftWaiting('lavorata', 'phone10');
  const { page, context, errors, start, atStart } = left;
  const spare = await startServer(build, left.spare.addr);
  await changedByAnother(spare, 'lavorata', start.id);
  await atStart();
  await says(page, /la tua modifica non è stata inviata/);
  // With the keys alone, as with a keyboard at a tablet.
  await page.locator(`[data-table="Q2"]`).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+ArrowRight');
  await button(page, 'Chiudi l’avviso').click();
  await page.waitForTimeout(1500);
  await stayed(page);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a click with no touch before it, as TalkBack makes, is work too', async () => {
  const left = await leftWaiting('talkback', 'phone13');
  const { page, context, errors, start, atStart } = left;
  const spare = await startServer(build, left.spare.addr);
  await changedByAnother(spare, 'talkback', start.id);
  await atStart();
  await says(page, /la tua modifica non è stata inviata/);
  await page.getByRole('tab', { name: 'Altro', exact: true }).evaluate((e) => e.click());
  await button(page, 'Chiudi l’avviso').evaluate((e) => e.click());
  await page.waitForTimeout(1500);
  await stayed(page);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a touch on the empty floor is not work: closing the notice goes on', async () => {
  const left = await leftWaiting('sfiorata', 'phone11');
  const { page, context, errors, start, atStart } = left;
  const spare = await startServer(build, left.spare.addr);
  await changedByAnother(spare, 'sfiorata', start.id);
  await atStart();
  await says(page, /la tua modifica non è stata inviata/);
  const floor = await page.evaluate(() => {
    const plan = document.querySelector('svg.plan') ?? document.querySelector('.plan svg');
    for (let y = innerHeight / 2; y < innerHeight; y += 23) {
      for (let x = 40; x < innerWidth - 40; x += 23) {
        const hit = document.elementFromPoint(x, y);
        if (plan.contains(hit) && !hit.closest('[data-table], [data-zone], .zone, [role="button"]')) return { x, y };
      }
    }
    return null;
  });
  await page.mouse.click(floor.x, floor.y);
  await button(page, 'Chiudi l’avviso').click();
  await wentOn(page);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

test('changes left and no server: the copy stays, usable, and does not go on later', async () => {
  const left = await leftWaiting('senza', 'phone6');
  const { page, context, errors, atStart } = left;
  await atStart();
  await tab(page, 'Altro');
  await says(page, /riprovo tra poco/);
  await page.getByText(SENDING).waitFor({ state: 'detached' });
  await button(page, 'Usa la versione del server').waitFor();
  const spare = await startServer(build, left.spare.addr);
  await connected(page);
  await page.waitForFunction(() => window.__calls.at(-1)[1] === false);
  await page.waitForTimeout(1000);
  await stayed(page);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

test('changes left and nothing goes out for ten seconds: the copy stays', async () => {
  const left = await leftWaiting('ferma', 'phone7');
  const { page, context, errors, atStart } = left;
  const spare = await startServer(build, left.spare.addr);
  // The access code has changed meanwhile: the server answers and takes nothing.
  await page.route('**/api/auth', (r) => r.fulfill({ status: 401, json: { error: 'Codice di accesso sbagliato.' } }));
  const from = Date.now();
  await atStart();
  await page.getByText(SENDING).waitFor();
  await page.getByText(SENDING).waitFor({ state: 'detached', timeout: 20000 });
  assert.ok(Date.now() - from >= 9000);
  await stayed(page);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

test('nothing left to send goes on at once; the page of the server says nothing to the app', async () => {
  const stored = { device: 'Telefono', name: 'Marco', server: server.url, pin: PIN, client: 'phone8' };
  const copy = await openApp(browser, { init: [newBridge, stored], allow: server.url });
  await copy.page.goto(copy.page.url() + '#send');
  await copy.page.reload();
  await wentOn(copy.page);
  const served = await openApp(browser, { url: server.url + '/app', init: [newBridge, stored] });
  await tab(served.page, 'Altro');
  await connected(served.page);
  assert.deepEqual(await calls(served.page), []);
  for (const { errors, context } of [copy, served]) {
    assert.deepEqual(errors, []);
    await context.close();
  }
});

/** A server that has moved on to a newer data format: all but the ping is refused. */
const refusing = (page) =>
  page.route(/\/api\/(?!ping)/, (r) =>
    r.fulfill({
      status: 426,
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type,x-pin,x-format' },
      json: { error: 'Questa versione è vecchia e il server non la accetta più.' },
    }),
  );

test('a change left in the copy is kept while the server refuses it, and arrives with the new version', async () => {
  const left = await leftWaiting('vecchia', 'phone9');
  const { page, context, errors, start, atStart } = left;
  const spare = await startServer(build, left.spare.addr);
  await refusing(page);
  await atStart();
  const message = page.getByRole('dialog', { name: 'Versione non aggiornata' });
  await message.getByRole('button', { name: 'Annulla' }).click();
  // The app stays in its copy, as when the server does not answer.
  // The line of the start goes at once, and the app does not leave its copy.
  await page.getByText(SENDING).waitFor({ state: 'hidden' });
  await page.waitForTimeout(1500);
  await stayed(page);
  await tab(page, 'Altro');
  await says(page, /non accetta più questa versione/);
  // The way out when the update cannot be done.
  await button(page, 'Usa la versione del server').waitFor();
  await button(page, 'Aggiorna l’app').click();
  await message.getByRole('button', { name: 'Aggiorna', exact: true }).click();
  // The dialog answers as it closes, after the click.
  await page.waitForFunction(() => window.__calls.some(([n]) => n === 'updateApp'));
  assert.equal((await onServer(spare, 'vecchia')).t[start.id].x, start.x);
  // The new version: the same storage, a server that accepts it.
  await page.unroute(/\/api\/(?!ping)/);
  await page.goto('about:blank');
  await atStart();
  await wentOn(page);
  assert.equal((await onServer(spare, 'vecchia')).t[start.id].x, start.x + 25);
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
