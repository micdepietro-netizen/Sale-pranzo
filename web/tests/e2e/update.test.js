// The update button of the server and its popups, with the real server and the
// answers of /api/update given by the test.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';
import sharing from './sharing.cjs';

const { launch, openApp } = browserHelpers;
const { PIN, buildServer, startServer } = serverHelpers;
const { at, back, button, choose, connected, mark, share, tab, until } = sharing;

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
  const fake = {
    version: 'v3.0.1',
    status: null,
    code: 200,
    post: 202,
    error: '',
    after: null,
    reads: 0,
    posts: [],
    at: 0,
  };
  fake.set = (state, more = {}) => {
    fake.status = { state, at: ++fake.at, version: fake.version, latest: 'v3.0.2', error: '', ...more };
  };
  fake.handle = (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      fake.posts.push(request.postDataJSON().action);
      const headers = fake.after ? { 'retry-after': String(fake.after) } : {};
      const json = fake.post === 202 ? { ok: true } : { error: fake.error };
      return route.fulfill({ status: fake.post, headers, json });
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

const CHECK = 'Controlla aggiornamenti';
const NEW = 'Disponibile v3.0.2';
const DONE = 'Aggiornato alla v3.0.2';

const card = (page) => page.locator('.card.updates');
const updateButton = (page) => card(page).getByRole('button');
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });

/** The words of the button, in brackets when off, once they are the expected ones. */
async function shows(page, expected) {
  const read = () =>
    updateButton(page).evaluateAll((all) => all.map((b) => (b.disabled ? `(${b.innerText})` : b.innerText)));
  const end = Date.now() + 20000;
  let now = await read();
  while (now.join() !== expected && Date.now() < end) {
    await page.waitForTimeout(50);
    now = await read();
  }
  assert.equal(now.join(), expected);
}

/** Where the button is, and that the block holds nothing but the version and it. */
async function place(page) {
  const label = await updateButton(page).innerText();
  const text = await card(page).innerText();
  assert.match(text, /^Server \S+\n+[^\n]+$/);
  assert.ok(text.endsWith(label), text);
  // The accessible name is what is written on it.
  assert.equal(await card(page).getByRole('button', { name: label, exact: true }).count(), 1, label);
  return updateButton(page).boundingBox();
}

/** A popup of title and buttons alone, centered, the title on one line; answers it. */
async function popup(page, title, buttons, press) {
  const d = dialog(page, title);
  await d.waitFor({ timeout: 20000 });
  assert.equal(await page.getByRole('dialog').count(), 1, 'one at a time');
  assert.deepEqual(await d.getByRole('button').allInnerTexts(), buttons);
  assert.equal(await d.innerText().then((t) => t.split(/\n+/)[0]), title);
  assert.equal(await d.locator('p').count(), 0);
  const [align, lines] = await d
    .locator('h2')
    .evaluate((h) => [getComputedStyle(h).textAlign, h.offsetHeight / parseFloat(getComputedStyle(h).fontSize)]);
  assert.equal(align, 'center');
  assert.ok(lines < 1.8, `${title}: ${lines} times its size`);
  await button(d, press).click();
  await d.waitFor({ state: 'detached' });
}

async function disconnect(page) {
  await button(page, 'Impostazioni collegamento').click();
  await button(page, 'Scollega').click();
  await back(page);
}

const PHONE = { viewport: { width: 360, height: 740 } };

test('a server without automatic updates shows only its version', async () => {
  const { page, context, errors } = await open(null);
  await tab(page, 'Altro');
  assert.equal(await heading(page).count(), 0, 'not connected');
  await connect(page);
  await page.getByText(/^Server \S+$/).waitFor();
  assert.equal(await updateButton(page).count(), 0);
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

test('check, popup, install and reload, on a button that never moves', async () => {
  const fake = fakeUpdates();
  fake.set('current');
  const { page, context, errors } = await open(fake, PHONE);
  await page.clock.install();
  await connect(page);
  await says(page, 'Server v3.0.1');
  await shows(page, CHECK);
  assert.equal(await page.getByRole('dialog').count(), 0, 'no popup by itself');
  const boxes = [await place(page)];

  await updateButton(page).click();
  await shows(page, '(Attendi 60)');
  boxes.push(await place(page));
  await page.clock.fastForward(2000);
  await shows(page, '(Attendi 58)');
  fake.set('current');
  await page.clock.fastForward(2000);
  await popup(page, 'Nessun aggiornamento', ['OK'], 'OK');
  await shows(page, '(Attendi 56)');
  boxes.push(await place(page));
  const reads = fake.reads;
  await page.clock.fastForward(30000);
  await shows(page, '(Attendi 26)');
  assert.equal(fake.reads, reads, 'no polling when nothing is going on');

  // The count goes on away from Altro, by the clock.
  await tab(page, 'Pianta');
  await page.clock.fastForward(20000);
  await tab(page, 'Altro');
  await shows(page, '(Attendi 6)');
  await page.clock.fastForward(6000);
  await shows(page, CHECK);

  await updateButton(page).click();
  await shows(page, '(Attendi 60)');
  fake.set('available');
  await page.clock.fastForward(2000);
  await popup(page, NEW, ['Annulla', 'Aggiorna'], 'Annulla');
  await shows(page, 'Aggiorna');
  boxes.push(await place(page));
  assert.deepEqual(fake.posts, ['check', 'check']);

  await updateButton(page).click();
  await popup(page, NEW, ['Annulla', 'Aggiorna'], 'Aggiorna');
  await shows(page, '(Aggiornamento…)');
  boxes.push(await place(page));
  fake.code = 502;
  await page.clock.fastForward(2000);
  await shows(page, '(Aggiornamento…)');
  fake.code = 200;
  fake.version = 'v3.0.2';
  fake.set('updated');
  await page.clock.fastForward(2000);
  const done = dialog(page, DONE);
  await done.waitFor();
  // Left unanswered, the button still loads the new page.
  await page.keyboard.press('Escape');
  await done.waitFor({ state: 'detached' });
  await shows(page, 'Ricarica');
  await says(page, 'Server v3.0.2');
  boxes.push(await place(page));
  assert.deepEqual(fake.posts, ['check', 'check', 'install']);
  for (const box of boxes) assert.deepEqual(box, boxes[0]);

  // A phone would open a sheet over the tab bar.
  await page.setViewportSize({ width: 1300, height: 1000 });
  await choose(page, 'Q2');
  const start = await at(page, 'Q2');
  await page.keyboard.press('Shift+ArrowRight');
  await tab(page, 'Altro');
  await Promise.all([page.waitForEvent('load'), updateButton(page).click()]);
  await until(page, (s, t) => s.tables.find((u) => u.id === t.id || (u.x === t.x + 25 && u.y === t.y)), start);
  assert.deepEqual(errors, []);
  await context.close();
});

test('asked too soon there is no popup, only the seconds the server says', async () => {
  const fake = fakeUpdates();
  Object.assign(fake, { post: 429, after: 23, error: 'Controllo appena chiesto: riprova tra un minuto.' });
  const { page, context, errors } = await open(fake, PHONE);
  await page.clock.install();
  await connect(page);
  await updateButton(page).click();
  await shows(page, '(Attendi 23)');
  await place(page);
  assert.equal(await page.getByRole('dialog').count(), 0);
  await page.clock.fastForward(23000);
  await shows(page, CHECK);
  // An older server says no seconds.
  fake.after = null;
  await updateButton(page).click();
  await shows(page, '(Attendi 60)');
  assert.deepEqual(errors, []);
  await context.close();
});

test('the popups of what fails, and of a new version installed from here', async () => {
  const fake = fakeUpdates();
  const { page, context, errors } = await open(fake, PHONE);
  await connect(page);
  fake.post = 500;
  await updateButton(page).click();
  await popup(page, 'Controllo non riuscito', ['OK'], 'OK');
  await shows(page, CHECK);
  await place(page);

  fake.post = 202;
  fake.set('available');
  await updateButton(page).click();
  await shows(page, '(Attendi 60)');
  fake.set('available');
  await popup(page, NEW, ['Annulla', 'Aggiorna'], 'Aggiorna');
  // The state before the request is read first: only a newer one answers it.
  const end = Date.now() + 10000;
  while (!fake.posts.includes('install') && Date.now() < end) await page.waitForTimeout(50);
  fake.set('failed', { error: 'Non riesco a leggere l’ultima versione da GitHub.' });
  await popup(page, 'Aggiornamento non riuscito', ['OK'], 'OK');
  await place(page);

  assert.deepEqual(errors, []);
  await context.close();
});

test('the result comes away from Altro, after the question that is open', async () => {
  const fake = fakeUpdates();
  const { page, context, errors } = await open(fake, PHONE);
  await connect(page);
  await share(page, 'attesa');
  await updateButton(page).click();
  await shows(page, '(Attendi 60)');
  await sharing.evenings(page);
  await page.getByRole('button', { name: 'Altre azioni per attesa' }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  const question = page.locator('dialog.confirm');
  await question.waitFor();
  fake.set('current');
  await page.waitForTimeout(2500);
  assert.equal(await question.count(), 1);
  assert.equal(await dialog(page, 'Nessun aggiornamento').count(), 0);
  await button(question, 'Annulla').click();
  await popup(page, 'Nessun aggiornamento', ['OK'], 'OK');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a new version found by others waits on the button; disconnecting stops reads and count', async () => {
  const fake = fakeUpdates();
  fake.set('available');
  const { page, context, errors } = await open(fake);
  await connect(page);
  await shows(page, 'Aggiorna');
  assert.equal(await page.getByRole('dialog').count(), 0);

  await updateButton(page).click();
  await popup(page, NEW, ['Annulla', 'Aggiorna'], 'Aggiorna');
  await shows(page, '(Aggiornamento…)');
  await disconnect(page);
  assert.equal(await heading(page).count(), 0);
  const reads = fake.reads;
  await page.waitForTimeout(2500);
  assert.equal(fake.reads, reads);

  fake.status = null;
  await connect(page);
  await shows(page, CHECK);
  await updateButton(page).click();
  await shows(page, '(Attendi 60)');
  await disconnect(page);
  await connect(page);
  await shows(page, CHECK);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a server that stays silent for two minutes fails the check', async () => {
  const fake = fakeUpdates();
  const { page, context, errors } = await open(fake);
  await page.clock.install();
  await connect(page);
  await updateButton(page).click();
  await shows(page, '(Attendi 60)');
  fake.code = 503;
  const failed = dialog(page, 'Controllo non riuscito');
  for (let i = 0; i < 70 && !(await failed.count()); i++) {
    await page.clock.fastForward(2000);
    await page.waitForTimeout(50);
  }
  await popup(page, 'Controllo non riuscito', ['OK'], 'OK');
  await shows(page, CHECK);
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
  await shows(page, '(Aggiornamento…)');
  fake.version = 'v3.0.2';
  fake.set('updated');
  await shows(page, 'Ricarica');
  assert.equal(await page.getByRole('dialog').count(), 0, 'no popup for what others did');

  // A change to a shared evening that cannot reach the server holds the reload.
  await share(page, 'aggiornamento');
  await page.route('**/api/ops', (r) => r.abort());
  await mark(page, 'Q2');
  await page.keyboard.press('Shift+ArrowRight');
  await tab(page, 'Altro');
  await button(page, 'Ricarica').click();
  const sending = dialog(page, 'Modifiche ancora in invio: riprova tra un momento.');
  await sending.waitFor();
  assert.deepEqual(await sending.getByRole('button').allInnerTexts(), ['OK']);
  await button(sending, 'OK').click();
  await place(page);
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
  await mark(page, 'Q2');
  await page.keyboard.press('Shift+ArrowRight');
  await tab(page, 'Altro');
  await button(page, 'Usa la versione del server').click();
  await question.getByRole('button', { name: 'Usa il server' }).click();
  await page.waitForFunction(() => window.__reloads === 2);
  assert.deepEqual(errors, []);
  await context.close();
});
