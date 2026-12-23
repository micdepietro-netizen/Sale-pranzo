// Arranging: the button, its options, the empty plan and the notice.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { idle, launch, openApp } = browserHelpers;

const PHONE = { viewport: { width: 412, height: 892 }, device: { hasTouch: true, isMobile: true } };
const TABLET = { viewport: { width: 1280, height: 800 }, device: { hasTouch: true, isMobile: true } };

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const saved = (state) => ({ init: [(s) => localStorage.setItem('simSale2', s), JSON.stringify(state)] });
const empty = saved({ tables: [], res: [] });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const main = (page) => page.locator('.dock .split button').first();
const arrow = (page) => button(page, 'Opzioni per disporre');
const options = (page, tablet) => page.getByRole(tablet ? 'region' : 'dialog', { name: 'Come disporli' });
const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
const busy = (page) => page.evaluate(() => document.documentElement.hasAttribute('data-busy'));
const tables = (page) => page.locator('[data-table]').count();

test('the main button arranges at once, shows the progress and holds the plan', async () => {
  for (const o of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, o);
    await page.evaluate(() => {
      window.seen = [];
      const dock = document.querySelector('.dock');
      new MutationObserver(() => {
        const main = dock.querySelector('.split button');
        const all = [...document.querySelectorAll('.dock button')];
        window.seen.push({
          text: main.textContent,
          held: all.filter((b) => b !== main && !b.disabled).map((b) => b.getAttribute('aria-label')),
          undo: document.querySelector('[aria-label="Annulla"]').disabled,
          said: dock.querySelector('.split + [role="status"]')?.textContent,
        });
      }).observe(dock, { subtree: true, childList: true, characterData: true, attributes: true });
    });
    await main(page).click();
    await idle(page);
    const seen = await page.evaluate(() => window.seen);
    const during = seen.filter((s) => s.text.startsWith('Dispongo'));
    assert.ok(during.length, 'the progress is shown');
    assert.match(during[0].text, /^Dispongo… \d+%$/);
    const last = during.at(-1);
    assert.deepEqual([last.held, last.undo], [[], true]);
    const said = new Set(during.map((s) => s.said).filter(Boolean));
    assert.ok(said.size >= 1 && said.size <= 4, `announced in few steps: ${[...said]}`);
    assert.equal(await main(page).innerText(), 'Disponi i tavoli');
    assert.equal(await button(page, 'Annulla').isDisabled(), false);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('the arrow opens the options on a phone, which close with the X or back', async () => {
  const { page, context, errors } = await openApp(browser, PHONE);
  assert.equal(await options(page).count(), 0);
  await arrow(page).click();
  assert.equal(await options(page).count(), 1);
  await button(options(page), 'Chiudi').click();
  assert.equal(await options(page).count(), 0);
  await arrow(page).press('Enter');
  await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'Chiudi');
  await page.keyboard.press('Escape');
  assert.equal(await options(page).count(), 0);
  await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'Opzioni per disporre');
  await arrow(page).click();
  assert.equal(await page.evaluate(() => window.appBack()), true);
  assert.equal(await options(page).count(), 0);
  // The button in the sheet closes it, so the progress is in sight.
  await arrow(page).click();
  await button(options(page), 'Disponi i tavoli').click();
  assert.equal(await options(page).count(), 0);
  await idle(page);
  assert.deepEqual(errors, []);
  await context.close();
});

test('on a tablet the options are in the right panel while no table is touched', async () => {
  const { page, context, errors } = await openApp(browser, TABLET);
  const region = options(page, true);
  assert.equal(await region.count(), 1);
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.equal(await button(region, 'Chiudi').count(), 0);
  assert.equal(await button(page, 'Disponi i tavoli').count(), 1);
  assert.equal(await arrow(page).count(), 0);
  // Back has nothing to close here.
  assert.equal(await page.evaluate(() => window.appBack()), false);
  await page.locator('[data-table="Q2"]').click();
  assert.equal(await region.count(), 0);
  await arrow(page).press('Enter');
  assert.equal(await region.count(), 1);
  assert.equal(await page.locator('[data-table][aria-pressed="true"]').count(), 0);
  assert.equal(await arrow(page).count(), 0);
  assert.ok(await region.evaluate((e) => e.contains(document.activeElement)), 'the keys follow');
  assert.equal(await page.evaluate(() => window.appBack()), false);
  assert.deepEqual(errors, []);
  await context.close();
});

test('every option writes its field', async () => {
  for (const o of [PHONE, TABLET]) {
    const tablet = o === TABLET;
    const { page, context, errors } = await openApp(browser, o);
    if (!tablet) await arrow(page).click();
    const panel = options(page, tablet);
    await panel.getByRole('radio', { name: /^Senza/ }).click();
    assert.equal((await state(page)).p.comfort, 'comodo');
    await panel.getByRole('radio', { name: /^Con capotavola/ }).click();
    assert.equal((await state(page)).p.comfort, 'compatto');

    const order = panel.getByRole('button', { name: /^Riempi in ordine/ });
    await order.press('Enter');
    const orders = panel.getByRole('button', { name: /(Saletta|Rettangolare|Quadrata), / });
    assert.equal(await orders.count(), 6);
    await button(panel, 'Saletta, Quadrata, Rettangolare').click();
    assert.equal((await state(page)).sim.order, 'SQR');
    assert.ok(await order.evaluate((e) => e === document.activeElement));
    assert.match(await order.textContent(), /Saletta, Quadrata, Rettangolare/);
    await order.click();
    await button(panel, 'Indietro').click();
    assert.equal((await state(page)).sim.order, 'SQR');

    const flip = async (name, key, value) => {
      await panel.getByRole('switch', { name }).click();
      assert.equal((await state(page)).p[key], value, name);
      assert.equal(await panel.getByRole('switch', { name }).isChecked(), value, name);
    };
    await flip('Quadrata a file orizzontali', 'rows', false);
    await flip('Saletta e Rettangolare unite', 'merge', true);
    assert.equal(await page.locator('.plan .door-open').count(), 0);
    await flip('Porte della Quadrata aperte', 'doors', true);
    assert.ok((await page.locator('.plan .door-open').count()) > 0, 'the floor is drawn again');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('Festa and Capienza massima fill the rooms', async () => {
  for (const o of [PHONE, TABLET]) {
    const tablet = o === TABLET;
    const { page, context, errors } = await openApp(browser, o);
    const open = async () => {
      if (!tablet) await arrow(page).click();
    };
    const quadrata = () =>
      tablet
        ? page.locator('.legend li', { hasText: 'Quadrata' }).locator('b').textContent()
        : page.locator('.rooms .quadrata b').textContent();
    await open();
    await button(options(page, tablet), 'Festa 4 file da 20').click();
    assert.equal(await quadrata(), '80');
    assert.equal((await state(page)).p.party, true);
    assert.equal(await options(page, tablet).count(), tablet ? 1 : 0);
    await open();
    await button(options(page, tablet), 'Capienza massima').click();
    assert.equal(await main(page).textContent(), 'Calcolo…');
    assert.equal(await options(page, tablet).count(), tablet ? 1 : 0);
    if (tablet) assert.ok(await button(options(page, tablet), 'Capienza massima').isDisabled());
    await idle(page);
    assert.equal((await state(page)).p.party, false);
    assert.ok((await tables(page)) > 30);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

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
  await button(options(page), 'Chiudi').click();
  await button(page, 'Annulla').click();
  assert.equal(await tables(page), before);
  assert.deepEqual(errors, []);
  await context.close();
});

test('with no tables the plan offers to arrange or to add, clear of the other controls', async () => {
  const sizes = [PHONE.viewport, { width: 360, height: 740 }, TABLET.viewport, { width: 1000, height: 600 }];
  for (const viewport of sizes) {
    const { page, context, errors } = await openApp(browser, { ...PHONE, viewport, ...empty });
    const card = page.locator('.no-tables');
    assert.match(await card.textContent(), /Nessun tavolo/);
    const box = await card.locator('> div').boundingBox();
    for (const other of await page.locator('.rooms, .legend, .top-row > .glass, .dock .glass, .split').all()) {
      const b = await other.boundingBox();
      const apart =
        box.x + box.width <= b.x || b.x + b.width <= box.x || box.y + box.height <= b.y || b.y + b.height <= box.y;
      assert.ok(apart, `${JSON.stringify(viewport)} ${JSON.stringify(box)} over ${JSON.stringify(b)}`);
    }
    await button(card, 'Aggiungi tavolo').click();
    assert.equal(await card.count(), 0, 'the plan is free for the tap');
    assert.equal(await page.locator('.dock [aria-label="Aggiungi tavolo"]').getAttribute('aria-pressed'), 'true');
    await page.locator('.dock [aria-label="Aggiungi tavolo"]').click();
    await button(card, 'Disponi i tavoli').click();
    await idle(page);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('a calculation that fails leaves the plan and says so for a moment', async () => {
  const { page, context } = await openApp(browser, PHONE);
  const before = (await state(page)).tables;
  await page.evaluate(() => {
    performance.now = () => {
      throw new Error('broken');
    };
  });
  await main(page).click();
  const notice = page.locator('.notice');
  await notice.getByText('Non sono riuscito a disporre i tavoli. Riprova.').waitFor();
  assert.equal(await notice.getAttribute('role'), 'status');
  await page.evaluate(() => delete performance.now);
  assert.deepEqual((await state(page)).tables, before);
  assert.equal(await busy(page), false);
  assert.equal(await main(page).innerText(), 'Disponi i tavoli');
  const [pill, dock] = [await notice.locator('span').boundingBox(), await main(page).boundingBox()];
  assert.ok(pill.y + pill.height <= dock.y, 'above the tools');
  const start = Date.now();
  await notice.locator('span').waitFor({ state: 'detached', timeout: 10000 });
  assert.ok(Date.now() - start > 2500);
  await context.close();
});

test('while arranging, the panel of the touched table cannot be edited', async () => {
  const { page, context, errors } = await openApp(browser, TABLET);
  await page.locator('[data-table="Q2"]').click();
  await main(page).click();
  const panel = page.getByRole('dialog');
  assert.equal(await busy(page), true);
  for (const name of ['Ruota', 'Elimina', 'Aggiungi un modulo'])
    assert.ok(await button(panel, name).isDisabled(), name);
  await idle(page);
  assert.deepEqual(errors, []);
  await context.close();
});
