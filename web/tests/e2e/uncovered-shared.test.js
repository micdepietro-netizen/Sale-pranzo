// The shared evening where no other test went: saved again, saved under another
// name when the server fails, replaced by others, and the page coming back.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';
import coverage from '../coverage.cjs';
import sharing from './sharing.cjs';

const { launch, openApp } = browserHelpers;
const { PIN, buildServer, startServer } = serverHelpers;
const { at, back, button, choose, connect, evenings, mark, openShared, row, saved, share, tab, until } = sharing;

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

const open = (options) => openApp(browser, { url: server.url + '/app', ...options });
const request = (path) => fetch(server.url + path, { headers: { 'x-pin': PIN, 'x-format': '2' } });
const onServer = async (name) => (await request('/api/serata?name=' + encodeURIComponent(name))).json();

/** Anna and Marco on a new shared evening. */
async function two(name) {
  const a = await open();
  const b = await open();
  await connect(a.page, 'Anna', 'Tablet');
  await share(a.page, name);
  await connect(b.page, 'Marco', 'Telefono');
  await openShared(b.page, name);
  return [a, b];
}

/** The pages have no error but those of the requests made to fail. */
async function end(...apps) {
  for (const { errors, context } of apps) {
    assert.deepEqual(errors, []);
    await context.close();
  }
}

/** Moves a table one step to the right and leaves it. */
async function move(page, label) {
  await tab(page, 'Pianta');
  const table = await at(page, label);
  await mark(page, label);
  await page.keyboard.press('Shift+ArrowRight');
  await until(page, (s, t) => s.tables.find((u) => u.id === t.id).x === t.x + 25, table);
  await page.keyboard.press('Escape');
  return table;
}

const moved = (s, t) => s.tables.find((u) => u.id === t.id)?.x === t.x + 25;

/** The server has the table moved, after a while at most. */
async function reaches(page, name, table) {
  for (let i = 0; i < 80; i++) {
    if ((await onServer(name)).doc?.t[table.id].x === table.x + 25) return;
    await page.waitForTimeout(250);
  }
  assert.fail(`the change did not reach «${name}»`);
}

/** Holds the next saving of a whole evening; fail() answers it with an error. */
async function holdSaving(page) {
  let held;
  const asked = new Promise((done) => (held = done));
  await page.route('**/api/serata', (route) => (route.request().method() === 'POST' ? held(route) : route.continue()));
  return {
    asked,
    async fail() {
      await (await asked).fulfill({ status: 500, json: { error: 'disco pieno' } });
      await page.unroute('**/api/serata');
    },
  };
}

/** Presses "Salva" on the open evening with another name. */
async function saveAs(page, name) {
  await tab(page, 'Altro');
  await back(page);
  await page.locator('.open-edit').click();
  const card = page.getByRole('form', { name: 'Serata aperta' });
  await card.getByRole('textbox', { name: 'Nome' }).fill(name);
  await card.getByRole('button', { name: 'Salva' }).click();
}

test('saving the open evening again keeps what the others did', async () => {
  const [a, b] = await two('ancora');
  const theirs = await move(b.page, 'Q5');
  await until(a.page, moved, theirs);
  const mine = await move(a.page, 'Q2');
  await share(a.page, 'ancora');
  await reaches(a.page, 'ancora', mine);
  await reaches(a.page, 'ancora', theirs);
  await until(b.page, moved, mine);
  await end(a, b);
});

test('saving under another name fails: what was done meanwhile stays in the evening of before', async () => {
  const [a, b] = await two('prima');
  const saving = await holdSaving(a.page);
  await saveAs(a.page, 'dopo');
  await saving.asked;
  const mine = await move(a.page, 'Q2');
  await saving.fail();
  await reaches(a.page, 'prima', mine);
  await until(b.page, moved, mine);
  assert.equal((await saved(a.page)).name, 'prima');
  assert.equal((await request('/api/serata?name=dopo')).status, 404);
  await end(a, b);
});

test('saving fails after another evening was opened: the changes still reach the one of before', async () => {
  const [a, b] = await two('altrove');
  await share(b.page, 'nuova');
  await openShared(b.page, 'altrove');
  const saving = await holdSaving(a.page);
  await saveAs(a.page, 'copia');
  await saving.asked;
  const mine = await move(a.page, 'Q2');
  await openShared(a.page, 'nuova');
  await saving.fail();
  await reaches(a.page, 'altrove', mine);
  await until(b.page, moved, mine);
  assert.equal((await saved(a.page)).name, 'nuova');
  await end(a, b);
});

test('saving fails while the evening could not be opened again: nothing is lost', async () => {
  const [a, b] = await two('chiusa');
  await a.page.route('**/api/serata?*', (route) => route.abort());
  await a.page.reload();
  await tab(a.page, 'Altro');
  await sharing.connected(a.page);
  const saving = await holdSaving(a.page);
  await saveAs(a.page, 'chiusa 2');
  await saving.asked;
  const mine = await move(a.page, 'Q2');
  await saving.fail();
  await a.page.unroute('**/api/serata?*');
  // Back, the network opens the channel again and the evening with it.
  await a.page.evaluate(() => dispatchEvent(new Event('online')));
  await reaches(a.page, 'chiusa', mine);
  await until(b.page, moved, mine);
  await end(a, b);
});

test('an evening saved over by another device replaces the plan here', async () => {
  const [a, b] = await two('sopra');
  await share(b.page, 'sua');
  const theirs = await move(b.page, 'Q5');
  await saveAs(b.page, 'sopra');
  await b.page.getByRole('dialog').getByRole('button', { name: 'Sostituisci' }).click();
  await until(a.page, moved, theirs);
  await end(a, b);
});

test('a booking added on each device at once: both are kept', async () => {
  const [a, b] = await two('arrivi');
  const count = (await saved(a.page)).res.length;
  for (const app of [a, b]) {
    await tab(app.page, 'Prenotazioni');
    await button(app.page, 'Aggiungi').click();
    const sheet = app.page.getByRole('dialog');
    await sheet.getByLabel('Nome', { exact: true }).fill(app === a ? 'Gialli' : 'Neri');
    await sheet.getByLabel('Nome', { exact: true }).blur();
    await button(sheet, 'Chiudi').click();
  }
  const both = (s, n) => s.res.length === n && ['Gialli', 'Neri'].every((name) => s.res.some((r) => r.n === name));
  await until(a.page, both, count + 2);
  await until(b.page, both, count + 2);
  await end(a, b);
});

test('a tab learns that another one shares its evening, and shares it too', async () => {
  const a = await open();
  await connect(a.page, 'Anna', 'Tablet');
  const page = await a.context.newPage();
  page.on('pageerror', (e) => a.errors.push(e.message));
  await coverage.start(page);
  await page.goto(server.url + '/app');
  await tab(page, 'Altro');
  await sharing.connected(page);
  const name = (await saved(page)).name;
  await share(page, name);
  await evenings(a.page);
  await row(a.page, name).getByText('aperta', { exact: true }).waitFor();
  await coverage.stop(page);
  await end(a);
});

test('a device that shares nothing still says it is there, now and then', async () => {
  const told = [];
  const a = await open({ routes: (page) => page.clock.install() });
  a.page.on('request', (r) => r.url().endsWith('/api/presence') && told.push(r.postDataJSON()));
  await connect(a.page, 'Anna', 'Tablet');
  const before = told.length;
  await a.page.clock.runFor(31000);
  await a.page.waitForTimeout(1000);
  assert.ok(told.length > before);
  assert.equal(told.at(-1).serata, '');
  await end(a);
});
