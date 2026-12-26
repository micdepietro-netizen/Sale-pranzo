// A table used by two groups stays one while it is dragged and another device
// changes the evening.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';
import sharing from './sharing.cjs';
import timed from './timed.cjs';

const { launch, openApp } = browserHelpers;
const { PIN, buildServer, startServer } = serverHelpers;
const { button, connect, openShared, saved, share, tab, table } = sharing;

let browser;
let server;
let state;
before(async () => {
  server = await startServer(buildServer());
  browser = await launch();
  state = await timed.timedState(browser, { date: '' });
});
after(async () => {
  await browser.close();
  await server.stop();
});

const open = (own) =>
  openApp(browser, {
    url: server.url + '/app',
    ...(own && {
      init: [(s) => localStorage.getItem('simSale2') || localStorage.setItem('simSale2', s), JSON.stringify(state)],
    }),
  });
const onServer = async (name) =>
  (await (await fetch(server.url + '/api/serata?name=' + name, { headers: { 'x-pin': PIN, 'x-format': '2' } })).json())
    .doc;
/** Place of the two records of the table: Ferri's and then Neri's. */
const two = (tables) =>
  Object.values(tables)
    .filter((t) => [2, 18].includes(t.p))
    .sort((a, b) => a.p - b.p)
    .map((t) => [t.x, t.y]);
const here = async (page) => two((await saved(page)).tables);
const there = async (name) => two((await onServer(name)).t);
/** Waits until the server has the records at these places. */
async function sent(name, places) {
  for (let i = 0; i < 100; i++) {
    if (JSON.stringify(await there(name)) === JSON.stringify(places)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.deepEqual(await there(name), places);
}
const together = (places) => {
  assert.equal(places.length, 2);
  assert.deepEqual(places[0], places[1]);
};

async function pick(page, id) {
  await table(page, id).focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'Chiudi');
  await table(page, id).focus();
}

/** Marks a table with no card, whose film leaves the plan out of reach of the keys. */
async function mark(page, id) {
  await table(page, id).click({ force: true });
  await table(page, id).focus();
}

/** Anna drags Q2 while Marco does `other`; then she lets go and takes it back. */
async function dragWhile(name, other, arrived) {
  const a = await open(true);
  const b = await open();
  await connect(a.page, 'Anna', 'Tablet');
  await share(a.page, name);
  await connect(b.page, 'Marco', 'Telefono');
  await openShared(b.page, name);
  await tab(a.page, 'Pianta');
  await tab(b.page, 'Pianta');
  const start = await here(a.page);
  together(start);
  const box = await table(a.page, 'Q2').boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await a.page.mouse.move(x, y);
  await a.page.mouse.down();
  await a.page.mouse.move(x + 20, y, { steps: 5 });
  await a.page.waitForFunction(
    (x0) => JSON.parse(localStorage.getItem('simSale2')).tables.find((t) => t.p === 2).x !== x0,
    start[0][0],
  );
  await other(b.page);
  // What Marco did is on Anna's screen.
  await a.page.waitForFunction(arrived);
  together(await here(a.page));
  // Where the table passes is not sent.
  assert.deepEqual(await there(name), start);
  await a.page.mouse.move(x + 50, y, { steps: 5 });
  await a.page.mouse.up();
  await a.page.waitForTimeout(300);
  const dropped = await here(a.page);
  together(dropped);
  assert.notDeepEqual(dropped, start);
  await sent(name, dropped);
  await a.page.keyboard.press('Escape');
  await button(a.page, 'Annulla').click();
  await sent(name, start);
  assert.deepEqual(await here(a.page), start);
  assert.deepEqual([a.errors, b.errors], [[], []]);
  await a.context.close();
  await b.context.close();
}

test('another table moved elsewhere during the drag', async () => {
  await dragWhile(
    'altro',
    async (page) => {
      await mark(page, 'Q5');
      await page.keyboard.press('Shift+ArrowUp');
    },
    () => JSON.parse(localStorage.getItem('simSale2')).tables.some((t) => t.p === 13 && t.y === 1160),
  );
});

test('the dragged table itself fixed elsewhere during the drag', async () => {
  await dragWhile(
    'stesso',
    async (page) => {
      await pick(page, 'Q2');
      await button(page, 'Fissa').click();
    },
    () => !!JSON.parse(localStorage.getItem('simSale2')).tables.find((t) => t.p === 2).lock,
  );
});
