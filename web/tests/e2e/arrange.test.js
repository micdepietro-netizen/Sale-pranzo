// Arranging: the button, its options, the empty plan and the notice.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { APP, fingers, idle, launch, openApp } = browserHelpers;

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
  // What goes by itself has its own region, which screen readers hear.
  const said = notice.getByRole('status');
  await page.evaluate(() => delete performance.now);
  assert.deepEqual((await state(page)).tables, before);
  assert.equal(await busy(page), false);
  assert.equal(await main(page).innerText(), 'Disponi i tavoli');
  const [pill, dock] = [await said.locator('span').boundingBox(), await main(page).boundingBox()];
  assert.ok(pill.y + pill.height <= dock.y, 'above the tools');
  const start = Date.now();
  await said.locator('span').waitFor({ state: 'detached', timeout: 10000 });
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
  const passages = page.locator('.plan .passages:not(.stale)');
  await button(page, 'Mostra passaggi e distanze').click();
  await passages.waitFor();
  // Only a full recalculation draws the passages again, and simulates the evening.
  await page.evaluate(() => {
    window.full = 0;
    const draw = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      window.full++;
      return draw.apply(this, args);
    };
  });
  const panel = options(page, true);
  await panel.getByRole('button', { name: /^Riempi in ordine/ }).click();
  await button(panel, 'Saletta, Rettangolare, Quadrata').click();
  await page.waitForFunction(() => window.full > 0);
  await passages.waitFor();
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

/** From now on the simulation of the evening fails, and with it the redraw. */
const breakRedraw = (page) =>
  page.evaluate(() => {
    const sort = Array.prototype.sort;
    Array.prototype.sort = function (...args) {
      // The arrivals, which only the simulation puts in order.
      if (this[0] && 'arr' in this[0]) throw new Error('broken');
      return sort.apply(this, args);
    };
  });

test('a redraw that fails puts the tables and the party rules back', async () => {
  const clear = async (page) => {
    await arrow(page).click();
    await button(options(page), 'Svuota la pianta').click();
    await button(page.getByRole('dialog', { name: 'Svuotare la pianta?' }), 'Svuota').click();
  };
  const cases = [
    ['Capienza massima', true, (page) => choose(page, 'Capienza massima')],
    ['Festa', false, (page) => choose(page, FESTA)],
    ['Svuota', false, clear],
  ];
  for (const [name, party, run] of cases) {
    const { page, context, errors } = await openApp(browser, { ...PHONE, ...(await arranged({ party })) });
    const before = await state(page);
    const shown = await tables(page);
    await breakRedraw(page);
    await run(page);
    const what = name === 'Svuota' ? 'svuotare la pianta' : 'disporre i tavoli';
    await page.getByText(`Non sono riuscito a ${what}. Riprova.`, { exact: true }).waitFor();
    assert.deepEqual(await state(page), before, name);
    assert.equal(await tables(page), shown, name);
    assert.equal(await button(page, 'Annulla').isDisabled(), true, `${name}: nothing was done`);
    assert.deepEqual(errors, [], name);
    await context.close();
  }
});

const ZONE = [2000, 1300, 200, 150];
const bare = (more) => saved({ tables: [], res: [], ...more });
const zones = async (page) => (await state(page)).zones;
/** Waits for the frame and the render after a gesture. */
const frame = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 1))));
/** Screen point of a point of the plan. */
const screenOf = (page, x, y) =>
  page.locator('svg.plan > g').evaluate(
    (g, [x, y]) => {
      const p = new DOMPoint(x, y).matrixTransform(g.getScreenCTM());
      return { x: p.x, y: p.y };
    },
    [x, y],
  );
const pressed = (page) =>
  Promise.all(['Aggiungi tavolo', 'Zona libera'].map((n) => button(page, n).getAttribute('aria-pressed')));

test('opening the options switches off the add and free zone modes', async () => {
  for (const o of [PHONE, TABLET]) {
    for (const mode of ['Aggiungi tavolo', 'Zona libera']) {
      const tablet = o === TABLET;
      // High enough to stay in sight above the sheet.
      const start = tablet ? {} : bare({ zones: [[2000, 500, 200, 150]] });
      const { page, context, errors } = await openApp(browser, { ...o, ...start });
      const touch = await fingers(page);
      // On a tablet the arrow is there only while a table is touched.
      if (tablet) await page.locator('[data-table="Q2"]').click();
      await button(page, mode).click();
      const before = await state(page);
      await arrow(page).click();
      assert.deepEqual(await pressed(page), ['false', 'false'], mode);
      if (!tablet) {
        // The tap that closes the sheet changes nothing.
        const spot = await screenOf(page, 2100, 575);
        assert.ok(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y).closest('[data-zone]'), spot));
        await touch.tap(spot);
        await options(page).waitFor({ state: 'detached' });
        await frame(page);
        assert.deepEqual(await state(page), before, mode);
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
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

/** A first opening closed while the tables are being placed: the next load is free to end it. */
async function cutShort() {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // The arrangement waits on short timers: here they never come.
  await page.addInitScript(() => {
    const real = window.setTimeout;
    if (!sessionStorage.getItem('cut')) window.setTimeout = (fn, ms, ...a) => (ms ? real(fn, ms, ...a) : 0);
    sessionStorage.setItem('cut', '1');
  });
  await page.goto('file://' + APP);
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-busy'));
  assert.equal((await state(page)).tables.length, 0);
  return { page, context, errors };
}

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
    await main(page).click();
    await idle(page);
    await button(page, 'Annulla').click();
    assert.equal(await tables(page), first);
    assert.equal(await button(page, 'Annulla').isDisabled(), true);
    assert.deepEqual(errors, []);
    await context.close();
  }
});
