// "Annulla" takes back what was written in the panel of a booking, with the
// table the booking was given for it.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';
import timed from './timed.cjs';
import sharing from './sharing.cjs';

const { launch, openApp, idle } = browserHelpers;
const { buildServer, startServer } = serverHelpers;
const { PHONE, TABLET, timedState } = timed;
const { connect, openShared, share, until } = sharing;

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

const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const panel = (page) => page.getByRole('dialog');
const tab = (page, name) => page.getByRole('tab', { name, exact: true }).click();
const seatsOf = (s) => s.tables.map((t) => [t.p, t.k, t.x, t.y]);

/** Verdi, 2 people, on a table of one module. */
async function verdi() {
  const sample = await timedState(browser);
  delete sample.sim.date;
  return {
    ...sample,
    tables: [{ id: 'T150', x: 150, y: 200, k: 1, h: [1, 1], p: 1 }],
    res: [{ id: 1, n: 'Verdi', t: '20:00', d: 120, p: 2, r: '', sh: 'A' }],
    nid: 9,
    sim: { ...sample.sim, stock: 4 },
  };
}

/** Opens Verdi, asks for eight more places and, once answered, runs `then`. */
async function eightMore(page, then) {
  await tab(page, 'Prenotazioni');
  await page
    .getByRole('tabpanel', { name: 'Prenotazioni', exact: true })
    .getByRole('button')
    .filter({ hasText: 'Verdi' })
    .click();
  const more = button(panel(page).getByRole('group', { name: 'Persone', exact: true }), 'Una persona in più');
  for (let i = 0; i < 8; i++) await more.click();
  await panel(page).getByText("C'è posto alle 20:00").waitFor();
  await then?.();
  await button(panel(page), 'Chiudi').click();
  await panel(page).waitFor({ state: 'detached' });
}

const moved = (page) =>
  page.waitForFunction(() => JSON.parse(localStorage.getItem('simSale2')).tables[0].k > 1, null, { timeout: 30000 });

for (const size of [PHONE, TABLET]) {
  test(`one "Annulla" brings back people and table, ${size.viewport.width} px`, async () => {
    const data = JSON.stringify(await verdi());
    const { page, context, errors } = await openApp(browser, {
      ...size,
      web: true,
      init: [(s) => localStorage.getItem('simSale2') || localStorage.setItem('simSale2', s), data],
    });
    const before = await state(page);
    await eightMore(page);
    await moved(page);
    await idle(page);
    await tab(page, 'Pianta');
    await button(page, 'Annulla').click();
    const after = await state(page);
    assert.equal(after.res[0].p, 2);
    assert.deepEqual(seatsOf(after), seatsOf(before));
    assert.equal(await button(page, 'Annulla').isDisabled(), true);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('shared: what the other device changed meanwhile stays', async () => {
  const a = await openApp(browser, { url: server.url + '/app' });
  const b = await openApp(browser, { url: server.url + '/app' });
  await connect(a.page, 'Anna', 'Tablet');
  await share(a.page, 'annulla-persone');
  await connect(b.page, 'Marco', 'Telefono');
  await openShared(b.page, 'annulla-persone');
  const first = (await state(a.page)).res[0];
  const open = async (page) => {
    await tab(page, 'Prenotazioni');
    await page
      .getByRole('tabpanel', { name: 'Prenotazioni', exact: true })
      .getByRole('button')
      .filter({ has: page.getByText(first.n, { exact: true }) })
      .click();
  };
  const press = async (page, group, name) =>
    button(panel(page).getByRole('group', { name: group, exact: true }), name).click();
  await open(a.page);
  await press(a.page, 'Persone', 'Una persona in più');
  await until(b.page, (s, r) => s.res.find((x) => x.id === r.id).p === r.p + 1, first);
  await open(b.page);
  await press(b.page, 'Durata', 'Durata più lunga');
  await until(a.page, (s, r) => s.res.find((x) => x.id === r.id).d === r.d + 5, first);
  // Once more in the same visit, on what the other has written.
  await press(a.page, 'Persone', 'Una persona in più');
  await button(panel(a.page), 'Chiudi').click();
  await until(b.page, (s, r) => s.res.find((x) => x.id === r.id).p === r.p + 2, first);
  await tab(a.page, 'Pianta');
  await button(a.page, 'Annulla').click();
  await until(b.page, (s, r) => s.res.find((x) => x.id === r.id).p === r.p, first);
  assert.equal((await state(a.page)).res.find((x) => x.id === first.id).d, first.d + 5);
  for (const app of [a, b]) {
    assert.deepEqual(app.errors, []);
    await app.context.close();
  }
});
