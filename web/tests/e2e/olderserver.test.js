// The copy inside a new app against a server not updated yet: a real one, with
// the headers it lets through, as interception would hide what the browser
// blocks.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import coverage from '../coverage.cjs';
import serverHelpers from '../server.cjs';
import sharing from './sharing.cjs';

const { APP, launch } = browserHelpers;
const { PIN, buildServer, startServer } = serverHelpers;
const { at, button, choose, connected, share, tab } = sharing;
const CONFIG = join(APP, '..', 'config.html');
const SENTENCE = /Il server è da aggiornare/;

let browser;
let server;
let url;
const asked = [];
/** As v3.0.1 answers: no x-format among the headers, no format in the ping. It takes all it gets. */
function olderServer() {
  return createServer((req, res) => {
    asked.push(req.method + ' ' + req.url);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'content-type,x-pin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    if (req.url === '/app') return res.writeHead(200, { 'content-type': 'text/html' }).end(readFileSync(APP));
    if (req.url.startsWith('/api/events')) {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      return res.write(`data: ${JSON.stringify({ type: 'hello', list: [], version: '3.0.1' })}\n\n`);
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: true, app: 'sale-pranzo', version: '3.0.1', seq: 1 }));
  });
}
const listen = (at = 0) => new Promise((done) => server.listen(at, '127.0.0.1', done));
const close = () => (server.closeAllConnections(), new Promise((done) => server.close(done)));
const writes = () => asked.filter((r) => r.startsWith('POST') || r.startsWith('DELETE'));
before(async () => {
  server = olderServer();
  await listen();
  url = `http://127.0.0.1:${server.address().port}`;
  browser = await launch();
});
after(async () => {
  await browser.close();
  await close();
});

async function open(file, init) {
  const context = await browser.newContext({ viewport: { width: 400, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(...init);
  // Recorded as openApp does.
  await coverage.start(page);
  const close = context.close.bind(context);
  context.close = async () => {
    await coverage.stop(page);
    return close();
  };
  await page.goto('file://' + file);
  return { page, context, errors };
}

test('the copy says that the server is to be updated, in the capsule and in Altro', async () => {
  const bridge = (server) => {
    const stored = { device: 'Telefono', name: 'Marco', server, pin: '123456', client: 'old' };
    window.AndroidApp = { config: () => JSON.stringify(stored), canUpdate: () => true, updateApp: () => {} };
    window.AndroidApp.updateState = () => JSON.stringify({ state: 'idle' });
  };
  const { page, context, errors } = await open(APP, [bridge, url]);
  await page.getByText('Il server è da aggiornare').first().waitFor();
  await page.getByRole('tab', { name: 'Altro' }).click();
  await page.getByRole('status').filter({ hasText: SENTENCE }).waitFor();
  assert.equal(await page.getByText(/non risponde/).count(), 0);
  assert.ok(!asked.some((r) => r.startsWith('POST')), 'nothing was written to the old server');
  assert.deepEqual(errors, []);
  await context.close();
});

test('the setup page says it too', async () => {
  const bridge = () => {
    window.AndroidApp = { config: () => null, saveConfig: () => assert.fail() };
  };
  const { page, context, errors } = await open(CONFIG, [bridge]);
  await page.locator('#device').fill('Telefono');
  await page.locator('#name').fill('Marco');
  await page.locator('#server').fill(url.replace('http://', ''));
  await page.locator('#pin').fill('123456');
  await page.locator('#save').click();
  await page.getByText(SENTENCE).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a page from a current server asks an older one for nothing when it connects', async () => {
  const context = await browser.newContext({ viewport: { width: 400, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const config = { server: url, name: 'Anna', device: 'Tablet', pin: PIN, client: 'anna' };
  await page.addInitScript((c) => localStorage.setItem('simSaleServer', JSON.stringify(c)), config);
  asked.length = 0;
  await page.goto(url + '/app');
  await page.getByText('Il server è da aggiornare').first().waitFor();
  assert.deepEqual(writes(), []);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the server put back to the older one: nothing is sent when the channel reopens', async (t) => {
  const current = await startServer(buildServer());
  const context = await browser.newContext({ viewport: { width: 1300, height: 1000 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(current.url + '/app');
  await tab(page, 'Altro');
  await button(page, 'Impostazioni collegamento').click();
  await page.getByLabel('Il tuo nome').fill('Anna');
  await page.getByLabel('Dispositivo').fill('Tablet');
  await page.getByLabel('Codice di accesso').fill(PIN);
  await button(page, 'Collega').click();
  await connected(page);
  await share(page, 'indietro');
  await at(page, 'Q2');
  await current.stop();
  const older = olderServer();
  // Closed also when the test fails, or the file would never end.
  t.after(() => (older.closeAllConnections(), older.close()));
  asked.length = 0;
  await new Promise((done) => older.listen(Number(current.addr.split(':')[1]), '127.0.0.1', done));
  await page.getByRole('status').filter({ hasText: SENTENCE }).first().waitFor({ timeout: 30000 });
  await choose(page, 'Q2');
  await page.keyboard.press('Shift+ArrowRight');
  await page.waitForTimeout(4000);
  assert.ok(asked.some((r) => r.startsWith('GET /api/ping')));
  assert.deepEqual(writes(), []);
  assert.deepEqual(errors, []);
  await context.close();
});
