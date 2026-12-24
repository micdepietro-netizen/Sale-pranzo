// Prenotazioni in a shared evening, against the real server.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';
import sharing from './sharing.cjs';
import timed from './timed.cjs';

const { launch, openApp } = browserHelpers;
const { PIN, buildServer, startServer } = serverHelpers;
const { connect, saved, share, tab, until } = sharing;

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

const booking = (id, n, t, p, o) => ({ id, n, t, p, d: 120, r: '', sh: 'A', ...o });

test('bug 32: a table used twice keeps both groups in a shared evening', async () => {
  const sample = await timed.timedState(browser);
  const res = [booking(1, 'Rossi', '19:30', 4, { d: 60 }), booking(2, 'Bianchi', '21:15', 4)];
  const data = { ...sample, name: 'prova', tables: [], res, nid: 9, sim: { ...sample.sim, stock: 1 } };
  delete data.sim.date;
  const app = await openApp(browser, {
    url: server.url + '/app',
    viewport: { width: 1280, height: 800 },
    init: [(s) => localStorage.getItem('simSale2') || localStorage.setItem('simSale2', s), JSON.stringify(data)],
  });
  const { page } = app;
  await connect(page, 'Anna', 'Tablet');
  await share(page, 'prova');
  await tab(page, 'Prenotazioni');
  for (const [name, id] of [
    ['Rossi', 1],
    ['Bianchi', 2],
  ]) {
    const list = page.getByRole('tabpanel', { name: 'Prenotazioni', exact: true });
    await list
      .getByRole('button')
      .filter({ has: page.getByText(name, { exact: true }) })
      .click();
    const panel = page.getByRole('dialog');
    await panel.getByRole('button', { name: 'Durata più lunga', exact: true }).click();
    await panel.getByText("C'è posto").waitFor({ timeout: 8000 });
    await panel.getByRole('button', { name: 'Chiudi', exact: true }).click();
    await until(page, (s, id) => s.tables.some((t) => t.p === id), id);
  }
  await page.waitForTimeout(2500);
  const answer = await fetch(server.url + '/api/serata?name=prova', { headers: { 'x-pin': PIN, 'x-format': '2' } });
  const shared = Object.values((await answer.json()).doc.t);
  assert.deepEqual(shared.map((t) => t.p).sort(), [1, 2]);
  assert.deepEqual((await saved(page)).tables.map((t) => t.p).sort(), [1, 2]);
  assert.deepEqual(app.errors, []);
  await app.context.close();
});
