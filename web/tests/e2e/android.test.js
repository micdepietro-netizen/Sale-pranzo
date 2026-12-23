// La pagina di configurazione dell'app Android e il simulatore dentro l'app,
// con un ponte Android finto e il server vero.
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import coverage from '../coverage.cjs';
import serverHelpers from '../server.cjs';

const { APP, launch, openApp } = browserHelpers;
const { PIN, buildServer, startServer } = serverHelpers;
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
  const { page, context, errors } = await openApp(browser, {
    url: undefined,
    init: [bridge, stored],
    allow: server.url,
  });
  await page.waitForFunction(() => /Collegato al server/.test(document.getElementById('srvSt').textContent));
  assert.equal(await page.isVisible('#srvForm'), false, 'the app has its own setup page');
  assert.equal(await page.isVisible('#srvOff'), false);
  assert.equal(await page.isVisible('#srvCopy'), true, 'this is the copy inside the app');
  await page.click('#srvReload');
  await page.click('#srvSettings');
  assert.deepEqual(await calls(page), [['reloadFromServer'], ['openSettings']]);
  await page.waitForFunction(() => /Anna · Tablet \(tu\)/.test(document.getElementById('who').textContent));
  assert.deepEqual(errors, []);
  await context.close();
});

test('if the server is off at start, the simulator works alone and connects when it comes back', async () => {
  const spare = await startServer(build);
  await spare.stop();
  const stored = { device: 'Telefono', name: 'Marco', server: spare.url, pin: PIN, client: 'phone1' };
  const { page, context, errors } = await openApp(browser, { init: [bridge, stored], allow: spare.url });
  await page.waitForFunction(() => /riprovo tra poco/.test(document.getElementById('srvSt').textContent), null, {
    timeout: 20000,
  });
  assert.ok((await page.locator('#plan g[data-i]').count()) > 0, 'the plan works meanwhile');
  const back = await startServer(build, spare.addr);
  await page.waitForFunction(() => /Collegato al server/.test(document.getElementById('srvSt').textContent), null, {
    timeout: 40000,
  });
  await back.stop();
  assert.deepEqual(errors, []);
  await context.close();
});
