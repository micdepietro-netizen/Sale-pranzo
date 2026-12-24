// The copy inside a new app against a server not updated yet: a real one, with
// the headers it lets through, as interception would hide what the browser
// blocks.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { APP, launch } = browserHelpers;
const CONFIG = join(APP, '..', 'config.html');
const SENTENCE = /Il server è da aggiornare/;

let browser;
let server;
let url;
const asked = [];
before(async () => {
  // As v3.0.1 answers: no x-format among the headers, no format in the ping.
  server = createServer((req, res) => {
    asked.push(req.method + ' ' + req.url);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'content-type,x-pin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    res.end(JSON.stringify({ ok: true, app: 'sale-pranzo', version: '3.0.1' }));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${server.address().port}`;
  browser = await launch();
});
after(async () => {
  await browser.close();
  server.closeAllConnections();
  server.close();
});

async function open(file, init) {
  const context = await browser.newContext({ viewport: { width: 400, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(...init);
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
