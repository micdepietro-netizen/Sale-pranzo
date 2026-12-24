// "Disponi i tavoli" with the new engine: the number of tables, the proposals,
// who changes table and "Rifai da zero".
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { idle, launch, openApp } = browserHelpers;

const PHONE = { viewport: { width: 412, height: 915 }, device: { hasTouch: true, isMobile: true } };
const TABLET = { viewport: { width: 1280, height: 800 }, device: { hasTouch: true, isMobile: true } };

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const table = (x, k, p, more) => ({ x, y: 800, sh: 'I', k, a: 0, rot: 0, mir: 0, h: [0, 0], in: 1, p, ...more });
const group = (id, n, p, more) => ({ id, n, t: '20:30', d: 120, p, r: '', sh: 'A', ...more });
const saved = (tables, res, sim) => ({
  init: [
    (s) => localStorage.getItem('simSale2') ?? localStorage.setItem('simSale2', s),
    JSON.stringify({
      name: '31/12',
      tables,
      res,
      sim: { open: '19:30', reset: 20, order: 'QRS', maxMoves: 4, ...sim },
    }),
  ],
});
const GROUPS = [group(1, 'Rossi', 4), group(2, 'Bianchi', 6), group(3, 'Verdi', 2), group(4, 'Neri', 8)];

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const arrange = (page) => page.locator('.dock .split button').first();
const region = (page) => page.getByRole('region', { name: 'Proposte' });
const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
const places = async (page) => (await state(page)).tables.map((t) => [t.p, t.x, t.y, t.k]);
/** The card is on screen and the search behind it has ended. */
async function searched(page) {
  await region(page).waitFor();
  await page.getByText('Cerco altre proposte').waitFor({ state: 'detached', timeout: 60000 });
}

test('without the number of tables the options ask for it, then arrange', async () => {
  for (const [o, role] of [
    [PHONE, 'dialog'],
    [TABLET, 'region'],
  ]) {
    const { page, context, errors } = await openApp(browser, { ...o, ...saved([], GROUPS) });
    await arrange(page).click();
    const options = page.getByRole(role, { name: 'Come disporli' });
    await options.getByRole('alert').waitFor();
    const field = options.getByRole('textbox', { name: 'Tavoli disponibili' });
    await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'Tavoli disponibili');
    assert.equal(await button(options, 'Conferma').isDisabled(), true);
    assert.equal((await state(page)).tables.length, 0);
    await field.fill('30');
    await button(options, 'Conferma').click();
    await region(page).waitFor();
    await searched(page);
    assert.equal((await state(page)).sim.stock, 30);
    assert.equal(new Set((await state(page)).tables.map((t) => t.p)).size, GROUPS.length);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('the proposals are one step of "Annulla", and leaving the section keeps the one shown', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...saved([], GROUPS, { stock: 30 }) });
  await arrange(page).click();
  await searched(page);
  assert.match(await region(page).innerText(), /Proposta 1 di \d/);
  assert.match(await region(page).innerText(), /20\s+seduti su 20/);
  const next = button(region(page), 'Proposta successiva');
  if (await next.isEnabled()) {
    await next.click();
    assert.match(await region(page).innerText(), /Proposta 2 di/);
  }
  const shown = await places(page);
  await page.getByRole('tab', { name: 'Altro' }).click();
  await page.getByRole('tab', { name: 'Pianta' }).click();
  assert.equal(await region(page).count(), 0);
  assert.deepEqual(await places(page), shown);
  await button(page, 'Annulla').click();
  assert.deepEqual(await places(page), []);
  assert.equal(await button(page, 'Annulla').isDisabled(), true);

  await arrange(page).click();
  await region(page).waitFor();
  await button(region(page), 'Tieni questa').click();
  assert.equal(await region(page).count(), 0);
  assert.ok((await places(page)).length);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a tablet lists the proposals in the right panel', async () => {
  const { page, context, errors } = await openApp(browser, { ...TABLET, ...saved([], GROUPS, { stock: 30 }) });
  await arrange(page).click();
  await searched(page);
  const boxes = region(page).locator('.proposal-box');
  const n = await boxes.count();
  await boxes.nth(n - 1).click();
  assert.equal(await boxes.nth(n - 1).getAttribute('aria-pressed'), 'true');
  await button(region(page), `Tieni la proposta ${n}`).click();
  assert.equal(await region(page).count(), 0);
  assert.equal(await page.getByRole('region', { name: 'Come disporli' }).count(), 1);
  await button(page, 'Annulla').click();
  assert.deepEqual(await places(page), []);
  assert.deepEqual(errors, []);
  await context.close();
});

test('who has a table keeps it, and a change is applied only once confirmed', async () => {
  // Rossi has the only table that seats four: making room for Villa moves them.
  const evening = saved(
    [table(1600, 2, 1), table(1900, 1, null)],
    [group(1, 'Rossi', 2), group(2, 'Villa', 4, { cap: 'no' })],
    { stock: 3, maxMoves: 0 },
  );
  for (const [o, role] of [
    [PHONE, 'dialog'],
    [TABLET, 'region'],
  ]) {
    const { page, context, errors } = await openApp(browser, { ...o, ...evening });
    const before = await places(page);
    const list = page.getByRole(role, { name: 'Cambia tavolo 1 gruppo' });
    await arrange(page).click();
    await list.waitFor();
    assert.match(await list.innerText(), /Rossi[\s\S]*Q1[\s\S]*Q2[\s\S]*Villa/);
    assert.deepEqual(await places(page), before);
    await button(list, 'Annulla, lascia tutto com’è').click();
    assert.equal(await list.count(), 0);
    assert.deepEqual(await places(page), before);

    await arrange(page).click();
    await button(list, 'Cambia e aggiungi Villa').click();
    const after = await places(page);
    // Rossi is at the small table, Villa has one.
    assert.deepEqual(
      after.filter((t) => t[0] === 1).map((t) => t[1]),
      [1900],
    );
    assert.ok(after.some((t) => t[0] === 2));
    await button(page, 'Annulla').click();
    assert.deepEqual(await places(page), before);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('"Rifai da zero" says who changes and asks first', async () => {
  // A table far larger than the couple needs is given up.
  const { page, context, errors } = await openApp(browser, {
    ...PHONE,
    ...saved([table(1600, 3, 1)], [group(1, 'Rossi', 2)], { stock: 30 }),
  });
  const before = await places(page);
  const question = page.getByRole('dialog', { name: 'Rifare da zero?' });
  const redo = async () => {
    await button(page, 'Opzioni per disporre').click();
    await button(page.getByRole('dialog', { name: 'Come disporli' }), 'Rifai da zero').click();
    await question.waitFor();
  };
  await redo();
  assert.match(await question.innerText(), /Cambia tavolo 1 gruppo:\s+Rossi: /);
  await button(question, 'Annulla').click();
  assert.deepEqual(await places(page), before);
  await redo();
  await button(question, 'Rifai').click();
  await idle(page);
  assert.notDeepEqual(await places(page), before);
  await button(page, 'Annulla').click();
  assert.deepEqual(await places(page), before);
  assert.deepEqual(errors, []);
  await context.close();
});
