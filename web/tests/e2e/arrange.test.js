// Arranging: the button, its options, the empty plan and the notice.
import liveHelpers from './live.cjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import browserHelpers from '../browser.cjs';
import {
  FESTA,
  HOOK,
  PHONE,
  TABLET,
  arranged,
  arrow,
  bare,
  browser,
  busy,
  button,
  choose,
  empty,
  frame,
  main,
  options,
  pressed,
  saved,
  replace,
  screenOf,
  state,
  tables,
  unseated,
  useBrowser,
} from './arrange.kit.mjs';

const { nothingToClose } = liveHelpers;
const { fingers, idle, openApp, openCard } = browserHelpers;

useBrowser();

test('the main button arranges at once and holds the plan until the first proposal', async () => {
  const start = await unseated();
  for (const o of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, { ...o, ...start });
    await page.evaluate(() => {
      window.seen = [];
      const dock = document.querySelector('.dock');
      new MutationObserver(() => {
        const main = dock.querySelector('.split button');
        if (main) window.seen.push(main.textContent);
      }).observe(dock, { subtree: true, childList: true, characterData: true, attributes: true });
    });
    await main(page).click();
    await idle(page);
    await page.getByRole('region', { name: 'Proposte' }).waitFor();
    assert.ok((await tables(page)) > 0);
    // A tablet keeps the button on screen.
    if (o === TABLET) assert.ok((await page.evaluate(() => window.seen)).includes('Calcolo…'));
    assert.equal(await button(page, 'Annulla').isDisabled(), false);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('the arrow opens the options on a phone, which close with the X or back', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...(await arranged()) });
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
  await nothingToClose(page);
  await openCard(page.locator('[data-table="Q2"]'));
  assert.equal(await region.count(), 0);
  await arrow(page).press('Enter');
  assert.equal(await region.count(), 1);
  assert.equal(await page.locator('[data-table][aria-pressed="true"]').count(), 0);
  assert.equal(await arrow(page).count(), 0);
  // The keys follow: the focus goes in once the panel is painted.
  await region.locator(':focus').waitFor({ timeout: 5000 });
  await nothingToClose(page);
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
    await replace(page);
    assert.equal(await quadrata(), '80');
    assert.equal((await state(page)).p.party, true);
    assert.equal(await options(page, tablet).count(), tablet ? 1 : 0);
    await open();
    await button(options(page, tablet), 'Capienza massima').click();
    await replace(page);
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
  const start = await arranged();
  const { page, context } = await openApp(browser, { ...PHONE, init: [HOOK, start.init[1]] });
  const before = (await state(page)).tables;
  // What cannot be handed to the engine.
  await page.evaluate(() => (window.live().p.broken = () => {}));
  await main(page).click();
  const notice = page.locator('.notice');
  await notice.getByText('Calcolo non riuscito, riprova').waitFor();
  // What goes by itself has its own region, which screen readers hear.
  const said = notice.getByRole('status');
  assert.deepEqual((await state(page)).tables, before);
  assert.equal(await busy(page), false);
  assert.equal(await main(page).innerText(), 'Disponi i tavoli');
  const [pill, dock] = [await said.locator('span').boundingBox(), await main(page).boundingBox()];
  assert.ok(pill.y + pill.height <= dock.y, 'above the tools');
  const from = Date.now();
  await said.locator('span').waitFor({ state: 'detached', timeout: 10000 });
  assert.ok(Date.now() - from > 2500);
  await context.close();
});

test('arranging closes the panel of the touched table', async () => {
  const { page, context, errors } = await openApp(browser, { ...TABLET, ...(await arranged()) });
  await openCard(page.locator('[data-table="Q2"]'));
  await main(page).click();
  await idle(page);
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a second start while arranging does nothing', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...(await unseated()) });
  const undo = button(page, 'Annulla');
  await main(page).click();
  await main(page)
    .dispatchEvent('click', undefined, { timeout: 1000 })
    .catch(() => {});
  await page.getByRole('region', { name: 'Proposte' }).waitFor();
  await undo.click();
  assert.equal(await undo.isDisabled(), true, 'one calculation, one step back');
  assert.equal((await state(page)).tables.length, 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('leaving Pianta while arranging still places the tables', async () => {
  const start = await unseated();
  for (const o of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, { ...o, ...start });
    await main(page).click();
    await page.getByRole('tab', { name: 'Serata' }).click();
    await idle(page);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('simSale2')).tables.length > 0);
    await page.getByRole('tab', { name: 'Pianta' }).click();
    assert.equal(await button(page, 'Annulla').isDisabled(), false);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('on a phone a tap on an empty spot closes the options, a pan or a pinch does not', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...empty });
  await arrow(page).click();
  // Above the sheet, which the two new controls made taller.
  const spot = { x: 206, y: 160 };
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

/** The check mark of a choice: its size, its color and how far it is from the right edge of its box. */
const markIn = (choice, box) =>
  choice.evaluate((e, box) => {
    const svg = e.querySelector('svg:last-of-type');
    const { width, height, right } = svg.getBoundingClientRect();
    const edge = e.closest(box).getBoundingClientRect().right;
    return { path: svg.innerHTML, width, height, color: getComputedStyle(svg).color, right: Math.round(edge - right) };
  }, box);

test('the chosen line of a list has the mark of "Ordina", on the right', async () => {
  const tables = [
    { x: 1600, y: 800, k: 2, h: [1, 1], p: 1 },
    { x: 2100, y: 800, k: 2, h: [1, 1], p: 2 },
  ];
  const res = ['Rossi', 'Verdi'].map((n, i) => ({ id: i + 1, n, p: 4, t: '20:30', d: 120, r: '' }));
  const narrow = { ...TABLET, viewport: { width: 960, height: 600 } };
  for (const o of [PHONE, TABLET, narrow]) {
    for (const colorScheme of ['light', 'dark']) {
      const where = `${o.viewport.width} ${colorScheme}`;
      const { page, context, errors } = await openApp(browser, {
        ...o,
        ...saved({ tables, res }),
        device: { ...o.device, colorScheme },
      });
      await page.getByRole('tab', { name: 'Prenotazioni' }).click();
      await button(page, 'Ordina').click();
      const wanted = await markIn(page.getByRole('menuitemradio', { checked: true }), '.menu');
      await page.keyboard.press('Escape');
      await page.getByRole('tab', { name: 'Pianta' }).click();

      const check = async (panel, name) => {
        const chosen = panel.locator('.row[aria-pressed="true"]');
        await chosen.waitFor();
        assert.match(await chosen.textContent(), name);
        assert.deepEqual(await markIn(chosen, '.card'), wanted, `${where} ${name}`);
        const lines = await panel.locator('.row[aria-pressed]').evaluateAll((all) =>
          all.map((e) => ({
            words: e.querySelector('.row-text').getBoundingClientRect().left - e.getBoundingClientRect().left,
            value: e.querySelector('.row-value')?.getBoundingClientRect().right,
          })),
        );
        assert.ok(
          lines.every((l) => l.words === 0),
          `${where} ${name}: the words start at the edge`,
        );
        const values = lines.map((l) => l.value).filter(Boolean);
        assert.ok(new Set(values).size <= 1, `${where} ${name}: the tables stay aligned ${values}`);
      };
      const arrange = options(page, o !== PHONE);
      if (!(await arrange.count())) await arrow(page).click();
      await arrange.getByRole('button', { name: /^Riempi in ordine/ }).click();
      await check(arrange, /Quadrata/);
      if (o === PHONE) await page.keyboard.press('Escape');

      await page.locator('[data-table="Q1"]').press('Enter');
      const sheet = page.getByRole('dialog');
      await button(sheet, 'Gruppo').click();
      await check(sheet, /Rossi.*Q1/);
      await sheet.getByRole('button', { name: /^Nessuna/ }).click();
      await button(sheet, 'Gruppo').click();
      await check(sheet, /^Nessuna/);
      assert.deepEqual(errors, [], where);
      await context.close();
    }
  }
});

test('the options do not follow to another section', async () => {
  const { page, context, errors } = await openApp(browser, TABLET);
  const tab = (name) => page.getByRole('tab', { name });
  const leave = async () => {
    await openCard(page.locator('[data-table="Q2"]'));
    await arrow(page).click();
    await tab('Serata').click();
  };
  await leave();
  // The first step back is one that can be seen.
  assert.equal(await page.evaluate(() => window.appBack()), true);
  assert.equal(await tab('Live').getAttribute('aria-selected'), 'true');
  await tab('Pianta').click();

  await leave();
  await page.setViewportSize(PHONE.viewport);
  await page.waitForFunction(() => !document.querySelector('.shell.wide'));
  assert.equal(await page.getByRole('tablist').evaluate((e) => e.inert), false);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a reservation removed while arranging leaves no table of its own', async () => {
  const start = await unseated();
  const { page, context, errors } = await openApp(browser, { ...PHONE, init: [HOOK, start.init[1]] });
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
    const said =
      name === 'Svuota' ? 'Non sono riuscito a svuotare la pianta. Riprova.' : 'Calcolo non riuscito, riprova';
    await page.getByText(said, { exact: true }).waitFor();
    assert.deepEqual(await state(page), before, name);
    assert.equal(await tables(page), shown, name);
    assert.equal(await button(page, 'Annulla').isDisabled(), true, `${name}: nothing was done`);
    assert.deepEqual(errors, [], name);
    await context.close();
  }
});

test('opening the options switches off the add and free zone modes', async () => {
  for (const o of [PHONE, TABLET]) {
    for (const mode of ['Aggiungi tavolo', 'Zona libera']) {
      const tablet = o === TABLET;
      // High enough to stay in sight above the sheet.
      const start = tablet ? {} : bare({ zones: [[2000, 80, 200, 100]] });
      const { page, context, errors } = await openApp(browser, { ...o, ...start });
      const touch = await fingers(page);
      // On a tablet the arrow is there only while a table is touched, and a tool
      // that works on the plan closes its card, which darkens it.
      if (tablet) {
        await openCard(page.locator('[data-table="Q2"]'));
        await button(page, mode).click();
        await arrow(page).waitFor({ state: 'detached' });
        assert.deepEqual(await pressed(page), mode === 'Zona libera' ? ['false', 'true'] : ['true', 'false'], mode);
        await context.close();
        continue;
      }
      await button(page, mode).click();
      const before = await state(page);
      await arrow(page).click();
      assert.deepEqual(await pressed(page), ['false', 'false'], mode);
      // The tap that closes the sheet changes nothing.
      const spot = await screenOf(page, 2100, 130);
      assert.ok(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y).closest('[data-zone]'), spot));
      await touch.tap(spot);
      await options(page).waitFor({ state: 'detached' });
      await frame(page);
      assert.deepEqual(await state(page), before, mode);
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});
