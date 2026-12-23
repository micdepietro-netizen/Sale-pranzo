// The update button of the server, with the real server and the answers of
// /api/update given by the test.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';

const { launch, openApp } = browserHelpers;
const { PIN, buildServer, startServer } = serverHelpers;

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

/** What the fake /api/update answers; the test changes it as it goes. */
function fakeUpdates() {
  const fake = { version: 'v3.0.1', status: null, code: 200, post: 202, error: '', reads: 0, posts: [], at: 0 };
  fake.set = (state, more = {}) => {
    fake.status = { state, at: ++fake.at, version: fake.version, latest: 'v3.0.2', error: '', ...more };
  };
  fake.handle = (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      fake.posts.push(request.postDataJSON().action);
      return route.fulfill({ status: fake.post, json: fake.post === 202 ? { ok: true } : { error: fake.error } });
    }
    if (request.method() !== 'GET') return route.continue();
    fake.reads++;
    if (fake.code !== 200) return route.fulfill({ status: fake.code, json: { error: fake.error } });
    return route.fulfill({ json: { version: fake.version, status: fake.status } });
  };
  return fake;
}

async function open(fake, options) {
  const app = await openApp(browser, { url: server.url + '/app', ...options });
  if (fake) await app.page.route('**/api/update', fake.handle);
  return app;
}

async function connect(page) {
  await page.fill('#srvName', 'Anna');
  await page.fill('#srvDev', 'Tablet');
  await page.fill('#srvPin', PIN);
  await page.click('#srvConnect');
  await page.waitForFunction(() => /Collegato al server/.test(document.getElementById('srvSt').textContent));
}

const says = (page, text) =>
  page.waitForFunction((t) => document.getElementById('updSt').textContent === t, text, { timeout: 20000 });

/** The update buttons that can be seen. */
async function buttons(page) {
  const shown = [];
  for (const id of ['updCheck', 'updInstall', 'updReload'])
    if (await page.isVisible('#' + id)) shown.push((await page.isEnabled('#' + id)) ? id : id + ' disabled');
  return shown;
}

const INSTALLING = 'Aggiornamento in corso: il server si ferma per qualche secondo.';

test('a server without automatic updates shows only its version', async () => {
  const { page, context, errors } = await open(null);
  assert.equal(await page.isVisible('#srvUpdate'), false, 'not connected');
  await connect(page);
  await page.waitForSelector('#srvUpdate', { state: 'visible' });
  assert.match(await page.textContent('#updVer'), /^Server \S+/);
  assert.deepEqual(await buttons(page), []);
  await page.click('#srvOff');
  assert.equal(await page.isVisible('#srvUpdate'), false);
  assert.deepEqual(errors, []);
  await context.close();
});

test('an older server shows nothing', async () => {
  const fake = fakeUpdates();
  fake.code = 404;
  const { page, context, errors } = await open(fake);
  await connect(page);
  await page.waitForTimeout(500);
  assert.equal(fake.reads, 1);
  assert.equal(await page.isVisible('#srvUpdate'), false);
  assert.deepEqual(errors, []);
  await context.close();
});

test('check, confirm, install and reload, without losing the plan', async () => {
  const fake = fakeUpdates();
  fake.set('current');
  const { page, context, errors } = await open(fake);
  await connect(page);
  await page.waitForSelector('#updCheck', { state: 'visible' });
  assert.equal(await page.textContent('#updVer'), 'Server v3.0.1');
  assert.equal(await page.textContent('#updSt'), '', 'an old result is not shown');
  assert.equal(await page.getAttribute('#updSt >> xpath=..', 'role'), 'status');

  await page.click('#updCheck');
  await says(page, 'Controllo in corso…');
  assert.deepEqual(await buttons(page), ['updCheck disabled']);
  fake.set('current');
  await says(page, 'Il server è già aggiornato.');
  assert.deepEqual(await buttons(page), ['updCheck']);
  const reads = fake.reads;
  await page.waitForTimeout(2500);
  assert.equal(fake.reads, reads, 'no polling when nothing is going on');

  await page.click('#updCheck');
  await says(page, 'Controllo in corso…');
  fake.set('available');
  await says(page, 'Disponibile la v3.0.2.');
  assert.equal(await page.textContent('#updWarn'), 'Il server si ferma per qualche secondo.');
  assert.deepEqual(await buttons(page), ['updInstall']);

  await page.click('#updInstall');
  await says(page, INSTALLING);
  assert.deepEqual(await buttons(page), ['updInstall disabled']);
  assert.equal(await page.textContent('#updWarn'), '');
  fake.code = 502;
  await page.waitForTimeout(2500);
  assert.equal(await page.textContent('#updSt'), INSTALLING, 'a restart is not a failure');
  fake.code = 200;
  fake.version = 'v3.0.2';
  fake.set('updated');
  await says(page, 'Server aggiornato alla v3.0.2.');
  assert.equal(await page.textContent('#updVer'), 'Server v3.0.2');
  assert.deepEqual(await buttons(page), ['updReload']);
  assert.deepEqual(fake.posts, ['check', 'check', 'install']);

  await page.click('#addRes');
  await page.fill('#rn0', 'Ospiti nuovi');
  await Promise.all([page.waitForEvent('load'), page.click('#updReload')]);
  await page.waitForFunction(() => document.getElementById('rn0')?.value === 'Ospiti nuovi');
  assert.deepEqual(errors, []);
  await context.close();
});

test('the errors of the server are shown, with the check button again', async () => {
  const fake = fakeUpdates();
  const { page, context, errors } = await open(fake);
  await connect(page);
  Object.assign(fake, { post: 429, error: 'Controllo appena chiesto: riprova tra un minuto.' });
  await page.click('#updCheck');
  await says(page, fake.error);
  assert.deepEqual(await buttons(page), ['updCheck']);

  fake.post = 202;
  await page.click('#updCheck');
  await says(page, 'Controllo in corso…');
  fake.set('failed', { error: 'Non riesco a leggere l’ultima versione da GitHub.' });
  await says(page, 'Non riesco a leggere l’ultima versione da GitHub.');
  assert.deepEqual(await buttons(page), ['updCheck']);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a new version found by others is offered on connecting; disconnecting stops the reads', async () => {
  const fake = fakeUpdates();
  fake.set('available');
  const { page, context, errors } = await open(fake);
  await connect(page);
  await says(page, 'Disponibile la v3.0.2.');
  assert.deepEqual(await buttons(page), ['updInstall']);

  await page.click('#updInstall');
  await says(page, INSTALLING);
  await page.click('#srvOff');
  assert.equal(await page.isVisible('#srvUpdate'), false);
  const reads = fake.reads;
  await page.waitForTimeout(2500);
  assert.equal(fake.reads, reads);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a server that stays silent for two minutes is reported', async () => {
  const fake = fakeUpdates();
  const { page, context, errors } = await open(fake);
  await page.clock.install();
  await connect(page);
  await page.click('#updCheck');
  await says(page, 'Controllo in corso…');
  fake.code = 503;
  for (let i = 0; i < 70 && (await page.textContent('#updSt')) === 'Controllo in corso…'; i++) {
    await page.clock.fastForward(2000);
    await page.waitForTimeout(50);
  }
  await says(page, 'Il server non risponde.');
  assert.deepEqual(await buttons(page), ['updCheck']);
  assert.deepEqual(errors, []);
  await context.close();
});

test('inside the app the reload is the app’s, after the changes have been sent', async () => {
  const fake = fakeUpdates();
  fake.set('installing');
  const stored = { device: 'Tablet', name: 'Anna', server: server.url, pin: PIN, client: 'upd1' };
  const bridge = (config) => {
    window.__reloads = 0;
    window.AndroidApp = { config: () => JSON.stringify(config), reloadFromServer: () => window.__reloads++ };
  };
  // The app's own copy of the page, which connects by itself.
  const { page, context, errors } = await openApp(browser, {
    allow: server.url,
    init: [bridge, stored],
    routes: (p) => p.route('**/api/update', fake.handle),
  });
  // An update asked by another device is in progress: it is followed.
  await says(page, INSTALLING);
  assert.deepEqual(await buttons(page), ['updInstall disabled']);
  fake.version = 'v3.0.2';
  fake.set('updated');
  await says(page, 'Server aggiornato alla v3.0.2.');

  // A change to a shared evening that cannot reach the server holds the reload.
  await page.fill('#scName', 'aggiornamento');
  await page.click('#scSave');
  await page.waitForFunction(() => /Serata aperta/.test(document.getElementById('srvSt').textContent));
  await page.route('**/api/ops', (r) => r.abort());
  await page.click('#addRes');
  await page.click('#updReload');
  await says(page, 'Modifiche ancora in invio: riprova tra un momento.');
  assert.equal(await page.evaluate(() => window.__reloads), 0);
  await page.unroute('**/api/ops');
  await page.waitForFunction(
    () => !/invio|non raggiungibile/.test(document.getElementById('srvSt').textContent),
    null,
    {
      timeout: 30000,
    },
  );
  await page.click('#updReload');
  assert.equal(await page.evaluate(() => window.__reloads), 1);
  assert.deepEqual(errors, []);
  await context.close();
});
