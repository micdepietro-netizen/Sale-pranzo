// The update button of the server, with the real server and the answers of
// /api/update given by the test.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';
import sharing from './sharing.cjs';

const { launch, openApp } = browserHelpers;
const { PIN, buildServer, startServer } = serverHelpers;
const { at, back, button, choose, connected, share, tab, until } = sharing;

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
  await sharing.connect(page, 'Anna', 'Tablet');
  await connected(page);
}

const says = (page, text) => page.getByText(text, { exact: true }).waitFor({ timeout: 20000 });
const heading = (page) => page.getByRole('heading', { name: 'Aggiornamenti' });

/** The update buttons that can be seen. */
async function buttons(page) {
  const shown = [];
  for (const name of ['Controlla aggiornamenti', 'Aggiorna adesso', 'Ricarica']) {
    const b = button(page, name);
    if (await b.isVisible()) shown.push((await b.isEnabled()) ? name : name + ' disabled');
  }
  return shown;
}

async function disconnect(page) {
  await button(page, 'Impostazioni collegamento').click();
  await button(page, 'Scollega').click();
  await back(page);
}

const CHECK = 'Controlla aggiornamenti';
const INSTALL = 'Aggiorna adesso';
const INSTALLING = 'Aggiornamento in corso: il server si ferma per qualche secondo.';
const WARNING = 'Il server si ferma per qualche secondo.';

test('a server without automatic updates shows only its version', async () => {
  const { page, context, errors } = await open(null);
  await tab(page, 'Altro');
  assert.equal(await heading(page).count(), 0, 'not connected');
  await connect(page);
  await page.getByText(/^Server \S+$/).waitFor();
  assert.deepEqual(await buttons(page), []);
  await disconnect(page);
  assert.equal(await heading(page).count(), 0);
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
  assert.equal(await heading(page).count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('check, confirm, install and reload, without losing the plan', async () => {
  const fake = fakeUpdates();
  fake.set('current');
  const { page, context, errors } = await open(fake);
  await connect(page);
  await says(page, 'Server v3.0.1');
  assert.equal(await page.getByText('Il server è già aggiornato.').count(), 0, 'an old result is not shown');

  await button(page, CHECK).click();
  await says(page, 'Controllo in corso…');
  assert.deepEqual(await buttons(page), [CHECK + ' disabled']);
  fake.set('current');
  await says(page, 'Il server è già aggiornato.');
  assert.deepEqual(await buttons(page), [CHECK]);
  const reads = fake.reads;
  await page.waitForTimeout(2500);
  assert.equal(fake.reads, reads, 'no polling when nothing is going on');

  await button(page, CHECK).click();
  await says(page, 'Controllo in corso…');
  fake.set('available');
  await says(page, 'Disponibile la v3.0.2.');
  await says(page, WARNING);
  assert.deepEqual(await buttons(page), [INSTALL]);

  await button(page, INSTALL).click();
  await says(page, INSTALLING);
  assert.deepEqual(await buttons(page), [INSTALL + ' disabled']);
  assert.equal(await page.getByText(WARNING, { exact: true }).count(), 0);
  fake.code = 502;
  await page.waitForTimeout(2500);
  assert.ok(await page.getByText(INSTALLING).isVisible(), 'a restart is not a failure');
  fake.code = 200;
  fake.version = 'v3.0.2';
  fake.set('updated');
  await says(page, 'Server aggiornato alla v3.0.2.');
  await says(page, 'Server v3.0.2');
  assert.deepEqual(await buttons(page), ['Ricarica']);
  assert.deepEqual(fake.posts, ['check', 'check', 'install']);

  await choose(page, 'Q2');
  const start = await at(page, 'Q2');
  await page.keyboard.press('Shift+ArrowRight');
  await tab(page, 'Altro');
  await Promise.all([page.waitForEvent('load'), button(page, 'Ricarica').click()]);
  await until(page, (s, t) => s.tables.find((u) => u.id === t.id || (u.x === t.x + 25 && u.y === t.y)), start);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the errors of the server are shown, with the check button again', async () => {
  const fake = fakeUpdates();
  const { page, context, errors } = await open(fake);
  await connect(page);
  Object.assign(fake, { post: 429, error: 'Controllo appena chiesto: riprova tra un minuto.' });
  await button(page, CHECK).click();
  await says(page, fake.error);
  assert.deepEqual(await buttons(page), [CHECK]);

  fake.post = 202;
  await button(page, CHECK).click();
  await says(page, 'Controllo in corso…');
  fake.set('failed', { error: 'Non riesco a leggere l’ultima versione da GitHub.' });
  await says(page, 'Non riesco a leggere l’ultima versione da GitHub.');
  assert.deepEqual(await buttons(page), [CHECK]);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a new version found by others is offered on connecting; disconnecting stops the reads', async () => {
  const fake = fakeUpdates();
  fake.set('available');
  const { page, context, errors } = await open(fake);
  await connect(page);
  await says(page, 'Disponibile la v3.0.2.');
  assert.deepEqual(await buttons(page), [INSTALL]);

  await button(page, INSTALL).click();
  await says(page, INSTALLING);
  await disconnect(page);
  assert.equal(await heading(page).count(), 0);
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
  await button(page, CHECK).click();
  await says(page, 'Controllo in corso…');
  fake.code = 503;
  for (let i = 0; i < 70 && (await page.getByText('Controllo in corso…').count()); i++) {
    await page.clock.fastForward(2000);
    await page.waitForTimeout(50);
  }
  await says(page, 'Il server non risponde.');
  assert.deepEqual(await buttons(page), [CHECK]);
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
  await tab(page, 'Altro');
  // An update asked by another device is in progress: it is followed.
  await says(page, INSTALLING);
  assert.deepEqual(await buttons(page), [INSTALL + ' disabled']);
  fake.version = 'v3.0.2';
  fake.set('updated');
  await says(page, 'Server aggiornato alla v3.0.2.');

  // A change to a shared evening that cannot reach the server holds the reload.
  await share(page, 'aggiornamento');
  await page.route('**/api/ops', (r) => r.abort());
  await choose(page, 'Q2');
  await page.keyboard.press('Shift+ArrowRight');
  await tab(page, 'Altro');
  await button(page, 'Ricarica').click();
  await says(page, 'Modifiche ancora in invio: riprova tra un momento.');
  assert.equal(await page.evaluate(() => window.__reloads), 0);
  // The server's page is asked for too: it says how much stays behind, and goes on if told.
  await button(page, 'Usa la versione del server').click();
  const question = page.getByRole('dialog', { name: 'Hai una modifica non ancora inviata' });
  await question.getByRole('button', { name: 'Annulla' }).click();
  assert.equal(await page.evaluate(() => window.__reloads), 0);
  await page.unroute('**/api/ops');
  await connected(page);
  await button(page, 'Ricarica').click();
  assert.equal(await page.evaluate(() => window.__reloads), 1);

  await page.route('**/api/ops', (r) => r.abort());
  await choose(page, 'Q2');
  await page.keyboard.press('Shift+ArrowRight');
  await tab(page, 'Altro');
  await button(page, 'Usa la versione del server').click();
  await question.getByRole('button', { name: 'Usa il server' }).click();
  await page.waitForFunction(() => window.__reloads === 2);
  assert.deepEqual(errors, []);
  await context.close();
});
