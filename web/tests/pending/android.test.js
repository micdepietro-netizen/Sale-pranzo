// The simulator inside the Android app, with a fake Android bridge and the real
// server.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';

const { launch, openApp } = browserHelpers;
const { PIN, buildServer, startServer } = serverHelpers;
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

const calls = (page) => page.evaluate(() => window.__calls);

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
