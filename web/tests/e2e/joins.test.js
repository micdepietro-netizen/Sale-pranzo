// What no single section covers: where the sections meet.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { APP, launch, openApp, idle } = browserHelpers;

const PHONE = { viewport: { width: 412, height: 892 }, device: { hasTouch: true, isMobile: true } };

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const booking = (id, o) => ({ id, n: '', t: '19:00', p: 1, d: 120, r: '', sh: 'A', ...o });
const table = (x, o) => ({ id: 'T' + x, x, y: 800, k: 2, h: [1, 1], p: null, ...o });
/** One person with no name at a table, and an empty table. */
const lonely = () => ({ tables: [table(1600, { p: 1 }), table(1950)], res: [booking(1)], nid: 2 });

async function open(tab, state = lonely()) {
  const app = await openApp(browser, {
    ...PHONE,
    web: true,
    init: [(s) => localStorage.getItem('simSale2') ?? localStorage.setItem('simSale2', s), JSON.stringify(state)],
  });
  if (tab) await app.page.getByRole('tab', { name: tab, exact: true }).click();
  return app;
}
const finish = async ({ context, errors }) => {
  assert.deepEqual(errors, []);
  await context.close();
};
const sheet = (page) => page.getByRole('dialog');
const row = (page) => page.getByRole('tabpanel', { name: 'Prenotazioni' }).getByRole('listitem').getByRole('button');
const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));

/** True when the sheet is painted over the bottom bar, which is inert under it. */
const overBar = (page) =>
  page.evaluate(() => {
    const tabs = document.querySelector('[role="tablist"]');
    tabs.inert = false;
    const { x, y, width, height } = tabs.getBoundingClientRect();
    const top = document.elementFromPoint(x + width / 2, y + height / 2);
    tabs.inert = true;
    return !!top.closest('[role="dialog"]');
  });

test('a group with no name is "Senza nome" on the panels of its table and of itself', async () => {
  const app = await open();
  const { page } = app;
  await page.locator('[data-table]').first().focus();
  await page.keyboard.press('Enter');
  await page.getByRole('dialog', { name: 'Senza nome', exact: true }).waitFor();
  assert.equal(await sheet(page).getByRole('heading', { level: 2 }).textContent(), 'Senza nome');
  await sheet(page).getByRole('button', { name: 'Chiudi' }).click();
  await page.getByRole('tab', { name: 'Prenotazioni', exact: true }).click();
  await row(page).click();
  await page.getByRole('dialog', { name: 'Senza nome', exact: true }).waitFor();
  await sheet(page).getByRole('button', { name: 'Elimina' }).click();
  assert.match(await page.locator('dialog.confirm p').textContent(), /^Senza nome, 1 persona alle/);
  await finish(app);
});

test('one person is said in the singular, on Pianta and in Serata', async () => {
  const app = await open();
  const { page } = app;
  assert.equal(
    await page.locator('[data-table]').first().getAttribute('aria-label'),
    'Q1, Senza nome, 1 persona, 6 posti',
  );
  await page.getByRole('tab', { name: 'Serata', exact: true }).click();
  await page.getByRole('tabpanel', { name: 'Serata' }).getByText('1 seduto', { exact: true }).waitFor();
  await finish(app);
});

test('the sheet of a table and of a group covers the bottom bar', async () => {
  const app = await open();
  const { page } = app;
  await page.locator('[data-table]').first().focus();
  await page.keyboard.press('Enter');
  await sheet(page).waitFor();
  assert.ok(await overBar(page), 'table');
  await sheet(page).getByRole('button', { name: 'Chiudi' }).click();
  await page.getByRole('tab', { name: 'Prenotazioni', exact: true }).click();
  await row(page).click();
  await sheet(page).waitFor();
  assert.ok(await overBar(page), 'booking');
  await finish(app);
});

test('the back button closes a question first, answering no', async () => {
  const app = await open('Prenotazioni');
  const { page } = app;
  await row(page).click();
  await sheet(page).getByRole('button', { name: 'Elimina' }).click();
  const question = page.locator('dialog.confirm');
  await question.waitFor();
  assert.equal(await page.evaluate(() => window.appBack()), true);
  await question.waitFor({ state: 'detached' });
  assert.equal(await sheet(page).count(), 1);
  assert.equal((await state(page)).res.length, 1);
  await finish(app);
});

test('a group kept longer with plus goes on, and is saved at release', async () => {
  const app = await open('Prenotazioni');
  const { page } = app;
  await row(page).click();
  const plus = sheet(page).getByRole('button', { name: 'Una persona in più' });
  await plus.hover();
  await page.mouse.down();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('simSale2')).res[0].p >= 5);
  await page.mouse.up();
  const { p } = (await state(page)).res[0];
  await page.waitForTimeout(500);
  assert.equal((await state(page)).res[0].p, p);
  assert.equal(await row(page).locator('strong').textContent(), `${p} persone`);
  await finish(app);
});

test('a setting changed during the first arrangement does not count as untouched', async () => {
  for (const change of ['party', 'zones']) {
    const context = await browser.newContext(PHONE.device);
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.claude = { hot: { snapshot: (take) => (window.live = take) } };
      const later = window.setTimeout;
      const held = [];
      window.setTimeout = (run, ms, ...args) => (ms === 0 ? held.push(run) : later(run, ms, ...args));
      window.release = () => {
        window.setTimeout = later;
        held.forEach((run) => run());
      };
    });
    await page.goto('file://' + APP);
    await page.locator('html[data-busy]').waitFor();
    await page.evaluate((what) => {
      const s = window.live();
      if (what === 'party') s.p.party = true;
      else s.zones.push([0, 0, 100, 100]);
      window.release();
    }, change);
    await idle(page);
    await page.getByRole('tab', { name: 'Altro', exact: true }).click();
    assert.equal((await state(page)).fresh, undefined, change);
    await context.close();
  }
});
