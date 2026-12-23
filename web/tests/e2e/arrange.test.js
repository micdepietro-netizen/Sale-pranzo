// Arranging: the button, its options, the empty plan and the notice.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { fingers, idle, launch, openApp } = browserHelpers;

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
  assert.equal(await options(page).count(), 0, 'the sheet closes, to show the empty plan');
  await button(page, 'Annulla').click();
  assert.equal(await tables(page), before);
  assert.deepEqual(errors, []);
  await context.close();
});

test('an empty plan is empty of any card', async () => {
  const sizes = [PHONE.viewport, { width: 360, height: 740 }, TABLET.viewport, { width: 1000, height: 600 }];
  for (const viewport of sizes) {
    const { page, context, errors } = await openApp(browser, { ...PHONE, viewport, ...empty });
    assert.equal(await page.getByText('Nessun tavolo').count(), 0);
    assert.equal(await button(page, 'Aggiungi tavolo').count(), 1, 'the tool alone');
    assert.equal(await button(page, 'Disponi i tavoli').count(), 1, 'the main button alone');
    // Across the middle of the screen there is only the drawing.
    const covered = await page.evaluate(() =>
      [0.3, 0.4, 0.5].filter((x) => !document.elementFromPoint(innerWidth * x, innerHeight / 2).closest('svg.plan')),
    );
    assert.deepEqual(covered, [], JSON.stringify(viewport));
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

/** The sample groups already in their places, with nothing to undo; p changes the rules. */
async function arranged(p) {
  const { page, context } = await openApp(browser, PHONE);
  const sample = await state(page);
  await context.close();
  return saved({ ...sample, p: { ...sample.p, ...p } });
}

/** Presses one of the options of the phone sheet and waits for it. */
async function choose(page, name) {
  await arrow(page).click();
  await button(options(page), name).click();
  await idle(page);
}

const FESTA = 'Festa 4 file da 20';
const rules = ({ party, frow, fside }) => ({ party, frow, fside });

/** The hot reload hook hands out the live state; text is a state to start from. */
const HOOK = (text) => {
  if (text) localStorage.setItem('simSale2', text);
  window.claude = { hot: { snapshot: (read) => (window.live = read) } };
};

test('a second start while arranging does nothing', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...(await arranged()) });
  const undo = button(page, 'Annulla');
  await main(page).click();
  assert.equal(await busy(page), true);
  await main(page).dispatchEvent('click');
  await idle(page);
  await undo.click();
  assert.equal(await undo.isDisabled(), true, 'one calculation, one step back');
  assert.deepEqual(errors, []);
  await context.close();
});

test('leaving Pianta while arranging still places the tables', async () => {
  const start = await arranged();
  for (const o of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, { ...o, ...start });
    await main(page).click();
    await page.getByRole('tab', { name: 'Serata' }).click();
    assert.equal(await busy(page), true);
    await idle(page);
    await page.getByRole('tab', { name: 'Pianta' }).click();
    assert.equal(await main(page).innerText(), 'Disponi i tavoli');
    assert.equal(await button(page, 'Annulla').isDisabled(), false);
    assert.deepEqual(errors, []);
    await context.close();
  }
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

test('undo after Festa brings back the party rules that were on, with their values', async () => {
  const start = await arranged({ party: true, frow: 50, fside: 35 });
  const { page, context, errors } = await openApp(browser, { ...PHONE, init: [HOOK, start.init[1]] });
  const before = await state(page);
  assert.deepEqual(rules(before.p), { party: true, frow: 50, fside: 35 });
  await choose(page, FESTA);
  // The values are part of the rules that come back.
  await page.evaluate(() => Object.assign(window.live().p, { frow: 60, fside: 40 }));
  await button(page, 'Annulla').click();
  const after = await state(page);
  assert.deepEqual([after.tables, rules(after.p)], [before.tables, rules(before.p)]);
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
  assert.deepEqual([now.tables, now.p.party], [festa, false]);
  // The step of Festa still carries what was before it.
  await button(page, 'Annulla').click();
  now = await state(page);
  assert.deepEqual([now.tables, now.p.party], [before, false]);
  assert.deepEqual(errors, []);
  await context.close();
});

test('on a phone a tap on an empty spot closes the options, a pan or a pinch does not', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...empty });
  await arrow(page).click();
  const spot = { x: 206, y: 230 };
  assert.ok(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y).closest('svg.plan'), spot));
  const touch = await fingers(page);
  await touch.drag(spot, { x: 260, y: 200 });
  assert.equal(await options(page).count(), 1, 'after a pan');
  const two = (d) => [
    { x: spot.x - d, y: spot.y, id: 1 },
    { x: spot.x + d, y: spot.y, id: 2 },
  ];
  await touch.start(...two(40));
  await touch.move(...two(80));
  await touch.end();
  assert.equal(await options(page).count(), 1, 'after a pinch');
  await touch.tap(spot);
  await options(page).waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('on a tablet a tap on an empty spot leaves the docked options', async () => {
  const { page, context, errors } = await openApp(browser, { ...TABLET, ...empty });
  const touch = await fingers(page);
  await touch.tap({ x: 500, y: 300 });
  assert.equal(await options(page, true).count(), 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a new fill order recalculates the whole evening', async () => {
  const { page, context, errors } = await openApp(browser, TABLET);
  // Only a full recalculation draws the passages again, and simulates the evening.
  await page.evaluate(() => {
    window.full = 0;
    const draw = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      // The passages are the only image as wide as the floor grid.
      if (this.width === 480) window.full++;
      return draw.apply(this, args);
    };
  });
  const panel = options(page, true);
  await panel.getByRole('button', { name: /^Riempi in ordine/ }).click();
  await button(panel, 'Saletta, Rettangolare, Quadrata').click();
  assert.equal(await page.evaluate(() => window.full), 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the current fill order is told as pressed', async () => {
  const { page, context, errors } = await openApp(browser, TABLET);
  const panel = options(page, true);
  await panel.getByRole('button', { name: /^Riempi in ordine/ }).click();
  await button(panel, 'Saletta, Rettangolare, Quadrata').click();
  await panel.getByRole('button', { name: /^Riempi in ordine/ }).click();
  const pressed = panel.getByRole('button', { pressed: true });
  assert.equal(await pressed.count(), 1);
  assert.match(await pressed.textContent(), /Saletta, Rettangolare, Quadrata/);
  assert.equal(await panel.locator('[aria-pressed="false"]').count(), 5);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the options do not follow to another section', async () => {
  const { page, context, errors } = await openApp(browser, TABLET);
  const tab = (name) => page.getByRole('tab', { name });
  const leave = async () => {
    await page.locator('[data-table="Q2"]').click();
    await arrow(page).click();
    await tab('Serata').click();
  };
  await leave();
  // The first step back is one that can be seen.
  assert.equal(await page.evaluate(() => window.appBack()), true);
  assert.equal(await tab('Pianta').getAttribute('aria-selected'), 'true');

  await leave();
  await page.setViewportSize(PHONE.viewport);
  await page.waitForFunction(() => !document.querySelector('.shell.wide'));
  assert.equal(await page.getByRole('tablist').evaluate((e) => e.inert), false);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a reservation removed while arranging leaves no table of its own', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, init: HOOK });
  await main(page).click();
  await idle(page);
  // This timer comes after the one the calculation waits on before reading the groups.
  const gone = await page.evaluate(
    () =>
      new Promise((done) => {
        document.querySelector('.dock .split button').click();
        setTimeout(() => {
          const running = document.documentElement.hasAttribute('data-busy');
          done({ running, id: window.live().res.shift().id });
        });
      }),
  );
  assert.equal(gone.running, true);
  await idle(page);
  const { tables: placed, res } = await state(page);
  const known = new Set(res.map((r) => r.id));
  assert.equal(known.has(gone.id), false);
  assert.deepEqual(
    placed.filter((t) => t.p != null && !known.has(t.p)),
    [],
  );
  assert.deepEqual(errors, []);
  await context.close();
});

test('a redraw that fails puts the tables back', async () => {
  const start = await arranged({ party: true });
  const { page, context } = await openApp(browser, { ...PHONE, ...start });
  const before = await state(page);
  const shown = await tables(page);
  await page.evaluate(() => {
    const draw = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      if (this.width === 480) throw new Error('broken');
      return draw.apply(this, args);
    };
  });
  await choose(page, 'Capienza massima');
  await page.getByText('Non sono riuscito a disporre i tavoli. Riprova.').waitFor();
  assert.deepEqual(await state(page), before);
  assert.equal(await tables(page), shown);
  assert.equal(await button(page, 'Annulla').isDisabled(), true, 'nothing was done');
  await context.close();
});
