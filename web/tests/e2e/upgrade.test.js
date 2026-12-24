// The new page on a device that v3.0.1 left sharing an evening. v301.json is
// what the page of v3.0.1 (b907cd8) kept in the browser while it shared "24/12",
// and the evening it left on the server.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';
import sharing from './sharing.cjs';

const { launch, openApp } = browserHelpers;
const { PIN, buildServer, startServer } = serverHelpers;
const { evenings, row, saved, tab, until } = sharing;

const v301 = JSON.parse(readFileSync(new URL('v301.json', import.meta.url), 'utf8'));

let browser;
let server;
before(async () => {
  server = await startServer(buildServer());
  browser = await launch();
  const put = await fetch(server.url + '/api/serata', {
    method: 'POST',
    headers: { 'x-pin': PIN, 'x-format': '2', 'content-type': 'application/json' },
    body: JSON.stringify({ name: '24/12', by: 'Anna', client: 'fixture', doc: v301.doc }),
  });
  assert.equal(put.status, 200);
});
after(async () => {
  await browser.close();
  await server.stop();
});

/** Opens the app on a browser that holds what v3.0.1 left there, once. */
function upgraded({ open } = {}) {
  const items = {
    simSale2: JSON.stringify(v301.state),
    simSaleServer: JSON.stringify({ server: server.url, name: 'Anna', device: 'Tablet', pin: PIN, client: 'anna' }),
    ...(open && { 'simSaleServer:open': open }),
  };
  const seed = (values) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
  };
  return openApp(browser, { url: server.url + '/app', init: [seed, items] });
}

/** "24/12" is on screen, open and shared. */
async function sharesIt(page) {
  await tab(page, 'Altro');
  await sharing.connected(page);
  await page.getByText(/^salvata alle \d\d:\d\d$/).waitFor();
  await evenings(page);
  await row(page, '24/12').getByText('aperta', { exact: true }).waitFor();
  await sharing.back(page);
  assert.equal((await saved(page)).name, '24/12');
  await tab(page, 'Pianta');
  await page.getByRole('button', { name: /^24\/12/ }).waitFor();
}

/** A change made by someone else reaches the page. */
async function follows(page, x) {
  const id = Object.keys(v301.doc.t)[0];
  const response = await fetch(server.url + '/api/ops', {
    method: 'POST',
    headers: { 'x-pin': PIN, 'x-format': '2', 'content-type': 'application/json' },
    body: JSON.stringify({
      name: '24/12',
      client: 'marco',
      by: 'Marco',
      ops: [{ k: 't', id, v: { ...v301.doc.t[id], x } }],
    }),
  });
  assert.equal(response.status, 200);
  await until(page, (s, m) => s.tables.find((t) => t.id === m.id)?.x === m.x, { id, x });
}

async function end({ errors, context }) {
  assert.deepEqual(errors, []);
  await context.close();
}

test('after the update the device goes on sharing its evening', async () => {
  const app = await upgraded({ open: v301.open });
  await sharesIt(app.page);
  await follows(app.page, 1507);
  await end(app);
});

/**
 * The server went back to v3.0.1: at the next load its page leaves in the browser
 * what items says, over the state it saves, which has no name.
 */
async function wentBack(page, state, items) {
  await page.evaluate(
    (left) => {
      addEventListener('pagehide', () => {
        for (const [key, value] of Object.entries(left)) {
          if (value === null) localStorage.removeItem(key);
          else localStorage.setItem(key, value);
        }
      });
    },
    { simSale2: JSON.stringify(state), ...items },
  );
  await page.reload();
}

test('the evening shared in v3.0.1 after the server went back is the one reopened', async () => {
  const put = await fetch(server.url + '/api/serata', {
    method: 'POST',
    headers: { 'x-pin': PIN, 'x-format': '2', 'content-type': 'application/json' },
    body: JSON.stringify({ name: '25/12', by: 'Anna', client: 'fixture', doc: v301.doc }),
  });
  assert.equal(put.status, 200);
  const app = await upgraded({ open: v301.open });
  const { page } = app;
  await sharesIt(page);
  await wentBack(page, v301.state, { 'simSaleServer:open': '25/12' });
  await tab(page, 'Altro');
  await sharing.connected(page);
  await page.getByText(/^salvata alle \d\d:\d\d$/).waitFor();
  assert.equal((await saved(page)).name, '25/12');
  await end(app);
});

test('work done in v3.0.1 with no evening to reopen is not replaced', async () => {
  const app = await upgraded({ open: v301.open });
  const { page } = app;
  await sharesIt(page);
  const [first, ...others] = v301.state.tables;
  // What the old page does with an evening to reopen that it cannot read: it
  // drops it, and the person goes on with the plan on screen.
  await wentBack(page, { ...v301.state, tables: [{ ...first, x: 1333 }, ...others] }, { 'simSaleServer:open': null });
  await tab(page, 'Altro');
  await sharing.connected(page);
  await page.getByText('non ancora salvata').waitFor();
  const kept = await saved(page);
  assert.equal(kept.tables[0].x, 1333);
  assert.notEqual(kept.name, '24/12');
  assert.equal(await page.evaluate(() => localStorage.getItem('simSaleServer:shared')), null);
  await evenings(page);
  await row(page, '24/12').waitFor();
  await end(app);
});

test('with nothing shared before, an old state is not saved yet', async () => {
  const app = await upgraded();
  await tab(app.page, 'Altro');
  await sharing.connected(app.page);
  await app.page.getByText('non ancora salvata').waitFor();
  assert.equal((await saved(app.page)).name, '31/12');
  await end(app);
});
