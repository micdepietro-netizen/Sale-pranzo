// "Posti per lato" while another device changes the same evening.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';
import sharing from './sharing.cjs';

const { launch, openApp } = browserHelpers;
const { buildServer, startServer } = serverHelpers;
const { button, choose, connect, openShared, saved, share, until } = sharing;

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

const l = { x: 1550, y: 800, sh: 'L', k: 6, a: 2, h: [1, 1], p: null, manual: 1, sides: Array(6).fill(null), of: null };
const popup = (page) => page.getByRole('dialog', { name: 'Posti per lato' });
const card = (page) => page.getByRole('dialog', { name: 'Tavolo libero' });
const plus = (page) => button(popup(page).getByRole('group', { name: 'Lato giallo' }), 'Aggiungi un posto').click();

/** Anna and Marco on a new shared evening with one table, Anna with the popup open. */
async function two(name) {
  const a = await openApp(browser, {
    url: server.url + '/app',
    init: [
      (s) => !localStorage.getItem('simSale2') && localStorage.setItem('simSale2', s),
      JSON.stringify({ tables: [l], res: [] }),
    ],
  });
  const b = await openApp(browser, { url: server.url + '/app' });
  await connect(a.page, 'Anna', 'Tablet');
  await share(a.page, name);
  await connect(b.page, 'Marco', 'Telefono');
  await openShared(b.page, name);
  await choose(a.page, 'Q1');
  await button(card(a.page), 'Posti per lato').click();
  // Six fit there: eight is a choice, also once the table is longer.
  await plus(a.page);
  await plus(a.page);
  await choose(b.page, 'Q1');
  return [a, b];
}
async function end(...apps) {
  for (const { errors, context } of apps) {
    assert.deepEqual(errors, []);
    await context.close();
  }
}

test('a longer table from the other device: the popup follows it, and OK writes on it', async () => {
  const [a, b] = await two('01/01');
  await button(card(b.page).getByRole('group', { name: 'Moduli' }), 'Aggiungi un modulo').click();
  await until(a.page, (s) => s.tables[0].k === 7);
  await popup(a.page).locator('.art text').filter({ hasText: '560 cm' }).waitFor();
  await button(popup(a.page), 'OK').click();
  await until(b.page, (s) => s.tables[0].sides?.[0] === 8 && s.tables[0].lock === 1);
  assert.equal((await saved(b.page)).tables[0].k, 7);
  await end(a, b);
});

for (const [what, evening, change] of [
  ['deletes the table', '02/01', (page) => button(card(page), 'Elimina').click()],
  ['gives it another shape', '03/01', (page) => card(page).getByRole('radio', { name: 'A U' }).click()],
  ['switches "Manuale" off', '04/01', (page) => card(page).getByRole('switch', { name: 'Manuale' }).click()],
]) {
  test(`the other device ${what}: the popup closes and writes nothing`, async () => {
    const [a, b] = await two(evening);
    await change(b.page);
    await popup(a.page).waitFor({ state: 'detached' });
    const [mine, theirs] = [await saved(a.page), await saved(b.page)];
    assert.deepEqual(mine.tables, theirs.tables);
    assert.ok(!mine.tables.some((t) => t.sides?.some((n) => n !== null)));
    await end(a, b);
  });
}
