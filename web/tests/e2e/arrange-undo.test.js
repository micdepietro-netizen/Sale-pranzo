// Arranging: undo, the free zones and the first opening.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import browserHelpers from '../browser.cjs';
import {
  FESTA,
  HOOK,
  PHONE,
  TABLET,
  ZONE,
  arranged,
  arrow,
  bare,
  browser,
  button,
  choose,
  cutShort,
  frame,
  options,
  rules,
  screenOf,
  state,
  tables,
  useBrowser,
  zones,
} from './arrange.kit.mjs';

const { fingers, idle, openApp } = browserHelpers;

useBrowser();

test('clearing the plan asks first and can be undone', async () => {
  const { page, context, errors } = await openApp(browser, PHONE);
  const before = await tables(page);
  const confirm = page.getByRole('dialog', { name: 'Svuotare la pianta?' });
  await arrow(page).click();
  await button(options(page), 'Svuota la pianta').click();
  await button(confirm, 'Annulla').click();
  assert.equal(await tables(page), before);
  // Back answers the question first, then closes the sheet.
  await button(options(page), 'Svuota la pianta').click();
  assert.equal(await page.evaluate(() => window.appBack()), true);
  await confirm.waitFor({ state: 'detached' });
  assert.equal(await options(page).count(), 1);
  assert.equal(await tables(page), before);
  await button(options(page), 'Svuota la pianta').click();
  await button(confirm, 'Svuota').click();
  await page.waitForFunction(() => !document.querySelector('[data-table]'));
  assert.equal(await options(page).count(), 0, 'the sheet closes, to show the empty plan');
  await button(page, 'Annulla').click();
  assert.equal(await tables(page), before);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Festa and Capienza massima can be undone', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...(await arranged()) });
  const before = (await state(page)).tables;
  for (const name of [FESTA, 'Capienza massima']) {
    await choose(page, name);
    assert.notDeepEqual((await state(page)).tables, before, name);
    await button(page, 'Annulla').click();
    assert.deepEqual((await state(page)).tables, before, name);
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('undo after Festa brings back the party rules that were off', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...(await arranged()) });
  const before = await state(page);
  await choose(page, FESTA);
  assert.equal((await state(page)).p.party, true);
  await button(page, 'Annulla').click();
  const after = await state(page);
  assert.deepEqual([after.tables, rules(after.p)], [before.tables, rules(before.p)]);
  assert.equal(after.p.party, false);
  assert.deepEqual(errors, []);
  await context.close();
});

test('undo after Festa or Capienza massima turns the party rules back on, and leaves the distances', async () => {
  const start = await arranged({ party: true, frow: 50, fside: 35 });
  const { page, context, errors } = await openApp(browser, { ...PHONE, init: [HOOK, start.init[1]] });
  const before = await state(page);
  for (const name of [FESTA, 'Capienza massima']) {
    await choose(page, name);
    // As typed in Altro after pressing the button.
    await page.evaluate(() => Object.assign(window.live().p, { frow: 60, fside: 40 }));
    await button(page, 'Annulla').click();
    const after = await state(page);
    assert.deepEqual(after.tables, before.tables, name);
    assert.deepEqual(rules(after.p), { party: true, frow: 60, fside: 40 }, name);
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('undo after Capienza massima leaves the party rules off if they were', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...(await arranged()) });
  await choose(page, 'Capienza massima');
  await button(page, 'Annulla').click();
  assert.equal((await state(page)).p.party, false);
  assert.deepEqual(errors, []);
  await context.close();
});

test('undo of other actions leaves the party rules alone', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...(await arranged()) });
  const before = (await state(page)).tables;
  await choose(page, FESTA);
  const festa = (await state(page)).tables;
  await choose(page, 'Capienza massima');
  await button(page, 'Annulla').click();
  let now = await state(page);
  assert.deepEqual([now.tables, now.p.party], [festa, true]);
  // The step of Festa still carries what was before it.
  await button(page, 'Annulla').click();
  now = await state(page);
  assert.deepEqual([now.tables, now.p.party], [before, false]);
  assert.deepEqual(errors, []);
  await context.close();
});

test('creating and deleting a free zone can be undone', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...bare({ zones: [] }) });
  const touch = await fingers(page);
  const undo = button(page, 'Annulla');
  const drag = async (from, to) => {
    await touch.drag(await screenOf(page, ...from), await screenOf(page, ...to));
    await frame(page);
  };
  await button(page, 'Zona libera').click();
  // Too small to be kept: nothing to undo.
  await drag([1600, 1350], [1630, 1450]);
  assert.equal(await undo.isDisabled(), true);

  await drag([2000, 1300], [2200, 1450]);
  assert.deepEqual(await zones(page), [ZONE]);
  await undo.click();
  assert.deepEqual(await zones(page), []);
  assert.equal(await page.locator('[data-zone]').count(), 0);
  assert.equal(await undo.isDisabled(), true);

  await drag([2000, 1300], [2200, 1450]);
  await touch.tap(await screenOf(page, 2100, 1375));
  await frame(page);
  assert.deepEqual(await zones(page), []);
  await undo.click();
  assert.deepEqual(await zones(page), [ZONE]);
  assert.equal(await page.locator('[data-zone]').count(), 1);
  // And then its creation.
  await undo.click();
  assert.deepEqual(await zones(page), []);
  assert.equal(await undo.isDisabled(), true);
  assert.deepEqual(errors, []);
  await context.close();
});

test('tables and zones are undone in the order they were changed', async () => {
  // A saved state with no zones field, as an old one.
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...bare() });
  const touch = await fingers(page);
  const undo = button(page, 'Annulla');
  const now = async () => [(await state(page)).tables.length, (await zones(page)).length];
  const [, given] = await now();
  const add = async (x, y) => {
    await button(page, 'Aggiungi tavolo').click();
    await touch.tap(await screenOf(page, x, y));
    await frame(page);
    await button(page, 'Chiudi').click();
    await button(page, 'Aggiungi tavolo').click();
  };
  await add(2100, 1000);
  await button(page, 'Zona libera').click();
  await touch.drag(await screenOf(page, 2000, 1300), await screenOf(page, 2200, 1450));
  await frame(page);
  await button(page, 'Zona libera').click();
  await add(2300, 1000);
  assert.deepEqual(await now(), [2, given + 1]);
  for (const left of [
    [1, given + 1],
    [1, given],
    [0, given],
  ]) {
    await undo.click();
    assert.deepEqual(await now(), left);
  }
  assert.equal(await undo.isDisabled(), true);
  assert.deepEqual(errors, []);
  await context.close();
});

test('undo of a table step leaves the zones alone', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, init: HOOK });
  await choose(page, FESTA);
  // As a zone changed meanwhile on another device.
  await page.evaluate((z) => window.live().zones.push(z), ZONE);
  const kept = await page.evaluate(() => window.live().zones);
  await button(page, 'Annulla').click();
  assert.deepEqual(await zones(page), kept);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a first opening whose arrangement never ended places the tables the next time', async () => {
  const { page, context, errors } = await cutShort();
  await page.reload();
  await idle(page);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('simSale2')).fresh);
  assert.ok((await tables(page)) > 0);
  // Once done it is not a first opening any more: emptied by the person, it stays empty.
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('simSale2'));
    localStorage.setItem('simSale2', JSON.stringify({ ...s, tables: [] }));
  });
  await page.reload();
  await idle(page);
  assert.equal(await tables(page), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a first opening cut short and then changed by the person is left as it is', async () => {
  const { page, context, errors } = await cutShort();
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('simSale2'));
    s.res[0].n = 'Rossi';
    localStorage.setItem('simSale2', JSON.stringify(s));
  });
  await page.reload();
  await idle(page);
  await page.waitForTimeout(500);
  await idle(page);
  assert.equal((await state(page)).tables.length, 0);
  assert.equal((await state(page)).res[0].n, 'Rossi');
  assert.deepEqual(errors, []);
  await context.close();
});

test('the arrangement of a first opening is not a step that "Annulla" takes back', async () => {
  for (const o of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, o);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('simSale2')).fresh);
    const first = await tables(page);
    assert.ok(first > 0);
    assert.equal(await button(page, 'Annulla').isDisabled(), true);
    // One asked for is.
    if (o === PHONE) await arrow(page).click();
    await button(options(page, o === TABLET), FESTA).click();
    await idle(page);
    await button(page, 'Annulla').click();
    assert.equal(await tables(page), first);
    assert.equal(await button(page, 'Annulla').isDisabled(), true);
    assert.deepEqual(errors, []);
    await context.close();
  }
});
