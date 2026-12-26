// "Disponi i tavoli" with the new engine: the number of tables, the proposals,
// who changes table and "Rifai da zero".
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { EIGHTEEN, WIDE, bookings, standing } from '../../test/engine/starts.kit.js';
import { fullEvening, tightEvening } from '../../test/evenings.js';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';
import { faint } from './a11y.kit.mjs';
import sharing from './sharing.cjs';
import timed from './timed.cjs';

const { idle, launch, openApp } = browserHelpers;
const { buildServer, startServer } = serverHelpers;
const { connect, openShared, share, tab } = sharing;
const { openTimed, timedState } = timed;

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

/**
 * Stands between the engine and the page: `edit` gets each message of the worker
 * and passes on what it likes with `send`.
 */
const between = (edit) => ({
  routes: (page) =>
    page.addInitScript(`{
      const edit = ${edit};
      const Real = window.Worker;
      window.Worker = class extends Real {
        set onmessage(send) {
          super.onmessage = (event) => edit(event.data, (data) => send({ data }));
        }
      };
    }`),
});
const at = (time) => new Date(`2026-12-24T${time}:00+01:00`);
/** The people of the evening who have a table on the plan. */
async function atTables(page) {
  const { tables, res } = await state(page);
  const seated = new Set(tables.map((t) => t.p));
  return res.filter((r) => seated.has(r.id)).reduce((sum, r) => sum + +r.p, 0);
}

test('without the number of tables the options ask for it, then arrange', async () => {
  for (const [o, role] of [
    [PHONE, 'dialog'],
    [TABLET, 'region'],
  ]) {
    const { page, context, errors } = await openApp(browser, { ...o, ...saved([], GROUPS) });
    await arrange(page).click();
    const options = page.getByRole(role, { name: 'Come disporli' });
    await options.locator('input[aria-invalid]').waitFor();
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

test('the steppers show the number they set', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...saved([], GROUPS, { stock: 30 }) });
  await button(page, 'Opzioni per disporre').click();
  const options = page.getByRole('dialog', { name: 'Come disporli' });
  const value = (name) => options.getByRole('textbox', { name }).inputValue();
  await button(options, 'Un tavolo in più').click();
  assert.equal(await value('Tavoli disponibili'), '31');
  await button(options, 'Uno spostamento in meno').click();
  assert.equal(await value('Spostamenti per gruppo'), '3');
  await options.getByRole('textbox', { name: 'Spostamenti per gruppo' }).fill('');
  assert.equal((await state(page)).sim.maxMoves, 99);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the buttons of the two numbers are aligned, also with no limit', async () => {
  for (const o of [PHONE, TABLET]) {
    for (const maxMoves of [4, 99]) {
      const { page, context } = await openApp(browser, { ...o, ...saved([], GROUPS, { stock: 30, maxMoves }) });
      if (o === PHONE) await button(page, 'Opzioni per disporre').click();
      const [first, second] = await page
        .locator('.limit')
        .evaluateAll((rows) =>
          rows.map((r) => [...r.querySelectorAll('button')].map((b) => Math.round(b.getBoundingClientRect().x))),
        );
      assert.deepEqual(second, first, `${maxMoves}`);
      await context.close();
    }
  }
});

test('"Capienza massima" and "Festa" leave no time without its table', async () => {
  // In each room a table used by one group and then another.
  const turns = (x, y, first) => [table(x, 2, first, { y, e: 1310 }), table(x, 2, first + 1, { y, s: 1310 })];
  const res = [group(1, 'A', 4), group(2, 'B', 4), group(3, 'C', 4), group(4, 'D', 4)];
  for (const name of ['Festa 4 file da 20', 'Capienza massima']) {
    const { page, context, errors } = await openApp(browser, {
      ...PHONE,
      ...saved([...turns(1600, 800, 1), ...turns(1600, 200, 3)], res, { stock: 30 }),
    });
    await button(page, 'Opzioni per disporre').click();
    await button(page, name).click();
    await button(page.locator('dialog.confirm'), 'Sostituisci').click();
    await page.locator('dialog.confirm').waitFor({ state: 'detached' });
    await idle(page);
    const timed = (await state(page)).tables.filter((t) => t.s !== undefined || t.e !== undefined);
    assert.deepEqual(
      timed.map((t) => [t.p, t.s, t.e]),
      name === 'Capienza massima'
        ? []
        : [
            [3, undefined, 1310],
            [4, 1310, undefined],
          ],
    );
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

test('the chosen proposal looks like the chosen one of a strip, and is read in light and dark', async () => {
  const { reservations: res, stock } = tightEvening(3);
  for (const colorScheme of ['light', 'dark']) {
    const { page, context, errors } = await openApp(browser, {
      ...TABLET,
      device: { ...TABLET.device, colorScheme },
      ...saved([], res, { stock, maxMoves: 1 }),
    });
    const look = (locator) =>
      locator.evaluate((e) => {
        const { backgroundColor, color, boxShadow } = getComputedStyle(e);
        return [backgroundColor, color, boxShadow];
      });
    const strip = await look(
      page.getByRole('radiogroup', { name: 'Capotavola' }).getByRole('radio', { checked: true }),
    );
    await arrange(page).click();
    await searched(page);
    const box = (pressed) => region(page).locator(`.proposal-box[aria-pressed="${pressed}"]`).first();
    assert.deepEqual(await look(box(true)), strip);
    assert.notEqual((await look(box(false)))[0], strip[0]);
    assert.equal(await box(true).evaluate((e) => getComputedStyle(e).borderTopWidth), '0px');
    assert.equal(await box(true).locator('.icon').count(), 1);
    assert.ok(await box(true).locator('.bad b').count(), 'someone has no table');
    assert.deepEqual(await faint(page), [], colorScheme);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('who has a table keeps it, and a change is applied only once confirmed', async () => {
  // Rossi has the only table that seats four: making room for Villa moves them.
  const evening = saved(
    [table(1600, 2, 1), table(1900, 1, null)],
    [group(1, 'Rossi', 2), group(2, 'Villa', 4, { cap: 'no' })],
    { stock: 3, maxMoves: 0 },
  );
  for (const o of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, { ...o, ...evening });
    const before = await places(page);
    const list = page.getByRole('dialog', { name: 'Cambia tavolo 1 gruppo' });
    await arrange(page).click();
    await list.waitFor();
    assert.match(await list.innerText(), /Rossi[\s\S]*Q1[\s\S]*Q2[\s\S]*Villa/);
    assert.deepEqual(await places(page), before);
    for (const leave of [
      () => button(list, 'Annulla').click(),
      () => button(list, 'Chiudi').click(),
      () => page.keyboard.press('Escape'),
    ]) {
      if (!(await list.count())) await arrange(page).click();
      await list.waitFor();
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Chiudi');
      await leave();
      assert.equal(await list.count(), 0);
      assert.deepEqual(await places(page), before);
    }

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
  assert.match(await question.innerText(), /Cambia tavolo 1 gruppo:\s+Rossi\s+2 persone alle 20:30/);
  // The table keeps its name: it is drawn once, without an arrow, and said in words.
  assert.deepEqual(await question.locator('li i').allInnerTexts(), ['Q1']);
  assert.equal(await question.locator('li .icon').count(), 0);
  assert.equal(await question.locator('li .sr-only').innerText(), 'resta a Q1, disposto diversamente');
  await button(question, 'Annulla').click();
  assert.deepEqual(await places(page), before);
  await redo();
  await button(question, 'Rifai').click();
  // Applied a moment after the dialog closes.
  await page.waitForFunction(() => !document.querySelector('button[aria-label="Annulla"]')?.disabled);
  assert.notDeepEqual(await places(page), before);
  await button(page, 'Annulla').click();
  assert.deepEqual(await places(page), before);
  assert.deepEqual(errors, []);
  await context.close();
});

test('"Rifai da zero" shows the tables with the signs of who changes table, the buttons always in sight', async () => {
  const look = (sign) =>
    sign.evaluate((e) => {
      const c = getComputedStyle(e);
      return [c.backgroundColor, c.color, c.width, c.height, c.borderRadius, c.font];
    });
  const inSight = (e) => {
    const box = e.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= innerHeight && e.contains(document.elementFromPoint(box.x + 30, box.y + 8));
  };
  // Its brother: Rossi makes room for Villa.
  const list = await openApp(browser, {
    ...PHONE,
    ...saved([table(1600, 2, 1), table(1900, 1, null)], [group(1, 'Rossi', 2), group(2, 'Villa', 4, { cap: 'no' })], {
      stock: 3,
      maxMoves: 0,
    }),
  });
  await arrange(list.page).click();
  const brother = await look(list.page.locator('li i').first());
  await list.context.close();

  const full = await timedState(browser);
  full.sim.stock = 70;
  // Gallo has lost its table: only the one it gets is drawn.
  full.tables = full.tables.filter((t) => t.p !== 19);
  for (const o of [PHONE, TABLET]) {
    const { page, context, errors } = await openTimed(browser, { ...o, state: full, now: at('17:00') });
    const before = await places(page);
    if (o === PHONE) await button(page, 'Opzioni per disporre').click();
    await button(page, 'Rifai da zero').click();
    const question = page.getByRole('dialog', { name: 'Rifare da zero?' });
    await question.waitFor();
    const rows = question.getByRole('listitem');
    const [, moving] = /Cambiano tavolo (\d+) gruppi:/.exec(await question.innerText());
    assert.ok(+moving > 9, moving);
    assert.equal(await rows.count(), +moving + 1);
    const gallo = rows.filter({ hasText: 'Gallo' });
    assert.match(await gallo.innerText(), /finora senza tavolo/);
    assert.equal(await gallo.locator('i').count(), 1);
    assert.equal(await gallo.locator('.icon').count(), 0);
    // From where to where, also for who does not see the arrow.
    assert.match(await rows.first().evaluate((e) => e.textContent), /[SRQ]\d+\s*va a\s*[SRQ]\d+$/);
    const green = question.locator('i.quadrata').first();
    assert.deepEqual(await look(green), brother);

    // The rows scroll, the rest does not.
    const ul = question.getByRole('list');
    assert.ok(await ul.evaluate((e) => e.scrollHeight > e.clientHeight));
    assert.ok(await question.evaluate((e) => e.scrollHeight <= e.clientHeight));
    const fades = () => ul.evaluate((e) => getComputedStyle(e).maskImage !== 'none');
    assert.equal(await fades(), true);
    for (const to of [0, 1e4]) {
      await ul.evaluate((e, y) => e.scrollTo(0, y), to);
      for (const name of ['Annulla', 'Rifai']) assert.equal(await button(question, name).evaluate(inSight), true, name);
      assert.equal(await question.getByText('Chi è già seduto non si muove.').evaluate(inSight), true);
    }
    assert.equal(await rows.last().evaluate(inSight), true);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('dialog ul')).maskImage === 'none');
    await button(question, 'Annulla').click();
    assert.deepEqual(await places(page), before);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('"Rifai da zero": where the tables of a group leave its name no room, they go under it', async () => {
  const { page, context } = await openApp(browser, {
    viewport: { width: 320, height: 700 },
    ...saved([table(1600, 3, 1), table(2000, 3, 1)], [group(1, '', 1)], { stock: 30 }),
  });
  await button(page, 'Opzioni per disporre').click();
  await button(page, 'Rifai da zero').click();
  const row = page.getByRole('dialog', { name: 'Rifare da zero?' }).getByRole('listitem');
  await row.waitFor();
  assert.equal(await row.locator('i').count(), 3);
  const [name, signs, all] = await row.evaluate((li) =>
    [li.querySelector('.who-name'), li.querySelector('.who-change'), li].map((e) => e.getBoundingClientRect().toJSON()),
  );
  assert.equal(name.width, all.width);
  assert.ok(signs.top >= name.bottom && signs.right === all.right);
  assert.match(await row.innerText(), /^Senza nome\s+1 persona\b/);
  // One group alone: its box is no higher than its row.
  assert.equal(await row.evaluate((li) => li.parentElement.getBoundingClientRect().height), all.height);
  await context.close();
});

test('54: on an overfull evening each proposal shown is the one on the plan', async () => {
  const { reservations, stock } = tightEvening(3);
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...saved([], reservations, { stock }) });
  await arrange(page).click();
  await searched(page);
  const next = button(region(page), 'Proposta successiva');
  for (;;) {
    const [, seated] = /(\d+)\s+seduti/.exec(await region(page).innerText());
    assert.equal(await atTables(page), +seated, await region(page).innerText());
    if (!(await next.isEnabled())) break;
    await next.click();
  }
  const shown = await places(page);
  await button(region(page), 'Tieni questa').click();
  assert.deepEqual(await places(page), shown);
  assert.deepEqual(errors, []);
  await context.close();
});

test('55: a proposal left open never moves who has sat down meanwhile', async () => {
  const list = saved(
    [table(1600, 2, 1), table(1900, 1, null)],
    [group(1, 'Rossi', 2), group(2, 'Villa', 4, { t: '21:00', cap: 'no' })],
    { stock: 3, maxMoves: 0, date: '2026-12-24' },
  );
  // Before the opening, for a group due earlier than it.
  const redo = saved([table(1600, 3, 1)], [group(1, 'Rossi', 2, { t: '19:00' })], { stock: 30, date: '2026-12-24' });
  for (const [evening, asked, later, ask, question, confirm] of [
    [
      list,
      '20:28',
      '20:40',
      async (page) => arrange(page).click(),
      'Cambia tavolo 1 gruppo',
      'Cambia e aggiungi Villa',
    ],
    [
      redo,
      '18:55',
      '19:05',
      async (page) => {
        await button(page, 'Opzioni per disporre').click();
        await button(page.getByRole('dialog', { name: 'Come disporli' }), 'Rifai da zero').click();
      },
      'Rifare da zero?',
      'Rifai',
    ],
  ]) {
    const { page, context, errors } = await openApp(browser, {
      ...PHONE,
      ...evening,
      routes: (p) => p.clock.setFixedTime(at(asked)),
    });
    await ask(page);
    const dialog = page.getByRole('dialog', { name: question });
    await dialog.waitFor();
    const before = await places(page);
    await page.clock.setFixedTime(at(later));
    await button(dialog, confirm).click();
    await page.locator('.notice').getByText('Rossi si è seduto, ricalcolo').waitFor({ timeout: 5000 });
    await idle(page);
    assert.deepEqual(
      (await places(page)).filter((t) => t[0] === 1),
      before.filter((t) => t[0] === 1),
    );
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('55: the list is withdrawn when one of its groups sits down', async () => {
  const { page, context } = await openApp(browser, {
    ...PHONE,
    ...saved(
      [table(1600, 2, 1), table(1900, 1, null)],
      [group(1, 'Rossi', 2), group(2, 'Villa', 4, { t: '21:00', cap: 'no' })],
      { stock: 3, maxMoves: 0, date: '2026-12-24' },
    ),
    routes: (p) => p.clock.setFixedTime(at('20:28')),
  });
  await arrange(page).click();
  const dialog = page.getByRole('dialog', { name: 'Cambia tavolo 1 gruppo' });
  await dialog.waitFor();
  await page.clock.setFixedTime(at('20:40'));
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await dialog.waitFor({ state: 'detached', timeout: 5000 });
  await context.close();
});

test('56: only the tables still to be carried are counted', async () => {
  const { page, context } = await openApp(browser, {
    ...PHONE,
    ...saved([], GROUPS, { stock: 30, date: '2026-12-24' }),
    routes: async (p) => {
      await p.clock.setFixedTime(at('20:00'));
      // A table carried at 19:00, already past, in every plan.
      await between((data, send) => {
        const past = { at: 1140, from: [0, 0], to: [80, 0] };
        if (data.plan?.tables) data.plan.moves = [...data.plan.moves, past];
        send(data);
      }).routes(p);
    },
  });
  await arrange(page).click();
  await region(page).waitFor();
  assert.match(await region(page).innerText(), /(^|\n)0\s+da spostare/);
  await context.close();
});

/** Anna on a phone and Marco on a tablet, on the same evening of a real server. */
async function together(engine) {
  const server = await startServer(buildServer());
  const url = server.url + '/app';
  const anna = await openApp(browser, {
    ...PHONE,
    url,
    ...saved([], tightEvening(3).reservations, { stock: 8 }),
    ...engine,
  });
  const marco = await openApp(browser, { ...TABLET, url });
  await connect(anna.page, 'Anna', 'Telefono');
  await share(anna.page, 'Prova');
  await connect(marco.page, 'Marco', 'Tablet');
  await openShared(marco.page, 'Prova');
  await tab(marco.page, 'Pianta');
  const change = () => button(marco.page, 'Un tavolo in più').click();
  const close = async () => {
    await anna.context.close();
    await marco.context.close();
    await server.stop();
  };
  return { page: anna.page, change, close };
}

test('57: another device changes the evening before the first plan, the page still goes to Pianta', async () => {
  const { page, change, close } = await together(
    between((data, send) => setTimeout(() => send(data), data.type === 'ready' ? 0 : 2500)),
  );
  await tab(page, 'Prenotazioni');
  await page.locator('.split-main:visible').click();
  await change();
  await page.getByRole('tab', { name: 'Pianta', selected: true }).waitFor({ timeout: 15000 });
  await close();
});

test('58: a change from another device while searching keeps the proposals, and one "Annulla"', async () => {
  const { page, change, close } = await together(
    between((data, send) => setTimeout(() => send(data), data.type === 'done' ? 3000 : 0)),
  );
  await tab(page, 'Pianta');
  await arrange(page).click();
  await region(page).waitFor();
  await change();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('simSale2')).sim.stock === 9);
  await searched(page);
  await button(region(page), 'Tieni questa').click();
  await button(page, 'Annulla').click();
  assert.deepEqual(await places(page), []);
  assert.equal(await button(page, 'Annulla').isDisabled(), true);
  await close();
});

test('59: a stopped search says so', async () => {
  const { page, context } = await openApp(browser, {
    ...PHONE,
    ...saved([], fullEvening(1).reservations, { stock: 60 }),
  });
  await arrange(page).click();
  await button(region(page), 'Ferma').click();
  assert.match(await region(page).innerText(), /Ricerca fermata/);
  assert.doesNotMatch(await region(page).innerText(), /non ce ne sono/);
  await context.close();
});

test('60: the list of who changes table names who got one at once', async () => {
  const { page, context } = await openApp(browser, {
    ...PHONE,
    ...saved(
      [table(1600, 3, 1), table(2000, 1, null)],
      [group(1, 'Rossi', 2), group(2, 'Villa', 4), group(3, 'Neri', 2)],
      { stock: 4 },
    ),
  });
  await arrange(page).click();
  const dialog = page.getByRole('dialog', { name: /Cambia tavolo/ });
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /Neri ha già avuto un tavolo/);
  await context.close();
});

test('61: the card says what a group left out is missing', async () => {
  for (const [more, said] of [
    [{ t: '' }, 'Fuori: Neri, manca l’ora'],
    [{ p: 0 }, 'Fuori: Neri, manca il numero di persone'],
  ]) {
    const { page, context } = await openApp(browser, {
      ...PHONE,
      ...saved([], [group(1, 'Rossi', 4), group(2, 'Neri', 3, more)], { stock: 30 }),
    });
    await arrange(page).click();
    await searched(page);
    assert.ok((await region(page).innerText()).includes(said), await region(page).innerText());
    await context.close();
  }
});

test('62: a failed search for others, and a proposal that cannot be applied, say so', async () => {
  const others = await openApp(browser, {
    ...PHONE,
    ...saved([], GROUPS, { stock: 30 }),
    routes: (p) =>
      p.addInitScript(() => {
        const send = Worker.prototype.postMessage;
        // No engine knows this kind: the question for the others fails.
        Worker.prototype.postMessage = function (m) {
          send.call(this, m.kind === 'alternatives' ? { ...m, kind: 'none' } : m);
        };
      }),
  });
  await arrange(others.page).click();
  await others.page.locator('.notice').getByText('Non ho trovato altre proposte.').waitFor({ timeout: 10000 });
  assert.equal(await region(others.page).count(), 1);
  await others.context.close();

  // A list that would leave Rossi out.
  const { page, context } = await openApp(browser, {
    ...PHONE,
    ...saved([table(1600, 2, 1), table(1900, 1, null)], [group(1, 'Rossi', 2), group(2, 'Villa', 4, { cap: 'no' })], {
      stock: 3,
      maxMoves: 0,
    }),
    ...between((data, send) => {
      const proposal = data.type === 'done' && data.plan.proposal;
      if (proposal) proposal.tables = proposal.tables.filter((t) => t.p !== 1);
      send(data);
    }),
  });
  await arrange(page).click();
  await button(page, 'Cambia e aggiungi Villa').click();
  await page.locator('.notice').getByText('Rossi resta senza tavolo').waitFor({ timeout: 5000 });
  await context.close();
});

test('63: better plans reach the plan at most every half second, the last one always', async () => {
  const { page, context } = await openApp(browser, {
    ...PHONE,
    ...saved([], GROUPS, { stock: 30 }),
    // After the first plan, six more 30 ms apart, each with a table shifted a little.
    ...between((data, send) => {
      window.queue ??= Promise.resolve();
      const wait = () => new Promise((done) => setTimeout(done, 30));
      window.queue = window.queue.then(async () => {
        send(data);
        if (data.type !== 'plan' || window.burst) return;
        window.burst = true;
        for (let n = 1; n <= 6; n++) {
          await wait();
          const plan = structuredClone(data.plan);
          plan.tables[0].x += 5 * n;
          send({ ...data, plan });
        }
      });
    }),
  });
  await page.evaluate(() => {
    window.changes = [];
    let last = '[]';
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      const tables = key === 'simSale2' && JSON.stringify(JSON.parse(value).tables);
      if (tables && tables !== last) window.changes.push([performance.now(), (last = tables)]);
      set.call(this, key, value);
    };
  });
  await arrange(page).click();
  await searched(page);
  const changes = await page.evaluate(() => window.changes);
  const gaps = changes.slice(1).map((c, i) => Math.round(c[0] - changes[i][0]));
  // The alternative found at the end may take the place of the best one at once.
  assert.ok(gaps.slice(0, -1).every((g) => g >= 450) && gaps.length <= 3, `gaps ${gaps}`);
  await context.close();
});

test('67: "Rifai da zero" is stopped by "Ferma" and by another section, leaving all as it is', async () => {
  const { page, context, errors } = await openApp(browser, {
    ...PHONE,
    // A table far larger than the couple needs: there is a better plan, 2 s away.
    ...saved([table(1600, 3, 1)], [group(1, 'Rossi', 2)], { stock: 30 }),
    ...between((data, send) => setTimeout(() => send(data), data.type === 'done' ? 2000 : 0)),
  });
  const before = await places(page);
  const redo = async () => {
    await button(page, 'Opzioni per disporre').click();
    await button(page.getByRole('dialog', { name: 'Come disporli' }), 'Rifai da zero').click();
  };
  for (const leave of [
    () => button(page, 'Ferma').click({ timeout: 5000 }),
    () => page.getByRole('tab', { name: 'Serata' }).click(),
  ]) {
    await redo();
    await leave();
    assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-busy')), false);
    await page.waitForTimeout(2500);
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.equal(await page.locator('.notice').innerText(), '');
    assert.deepEqual(await places(page), before);
  }
  assert.deepEqual(errors, []);
  await context.close();
});

// The end of the search comes only when the page is told to let it through.
const held = between((data, send) => {
  if (data.type !== 'done' || window.letGo) return send(data);
  (window.waiting ??= []).push(() => send(data));
});
const letGo = (page) =>
  page.evaluate(() => {
    window.letGo = true;
    window.waiting?.forEach((send) => send());
  });

test('"Ferma" is one pill in the card and in the notice, seen on both in light and dark', async () => {
  for (const o of [PHONE, TABLET])
    for (const colorScheme of ['light', 'dark']) {
      const look = async (tables, res, start) => {
        const { page, context, errors } = await openApp(browser, {
          ...o,
          device: { ...o.device, colorScheme },
          ...saved(tables, res, { stock: 30 }),
          ...held,
        });
        await start(page);
        const pill = button(page, 'Ferma');
        await pill.waitFor();
        const found = await pill.evaluate((b) => {
          const { backgroundColor, ...style } = getComputedStyle(b);
          const names = ['color', 'fontSize', 'fontWeight', 'padding', 'borderRadius', 'textDecorationLine'];
          return {
            same: [...names.map((name) => style[name]), b.offsetWidth, b.offsetHeight],
            fill: backgroundColor,
            under: getComputedStyle(b.parentElement).backgroundColor,
          };
        });
        assert.equal(found.same.at(-1), 44);
        // The tables of the plan are still going to their places.
        const pale = (await faint(page)).filter((said) => /^"(Ferma|Cerco|Rifaccio)/.test(said));
        assert.deepEqual(pale, [], colorScheme);
        assert.deepEqual(errors, []);
        await context.close();
        return found;
      };
      const card = await look([], GROUPS, (page) => arrange(page).click());
      const notice = await look([table(1600, 3, 1)], [group(1, 'Rossi', 2)], async (page) => {
        if (o === PHONE) await button(page, 'Opzioni per disporre').click();
        await button(page, 'Rifai da zero').click();
      });
      assert.deepEqual(notice.same, card.same);
      const light = (color) => {
        const [r, g, b] = color.match(/[\d.]+/g).map((v) => (v / 255) ** 2.2);
        return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
      };
      const [low, high] = [light(notice.fill), light(notice.under)].sort((a, b) => a - b);
      assert.ok(high / low >= 3, `${colorScheme}: ${notice.fill} on ${notice.under}`);
    }
});

test('the proposals stay where they are when the search ends', async () => {
  for (const [o, parts] of [
    [PHONE, [':scope', '.round', '.proposal-numbers', '.pri']],
    [TABLET, ['h2', '.proposal-box']],
  ]) {
    const { page, context } = await openApp(browser, { ...o, ...saved([], GROUPS, { stock: 30 }), ...held });
    const boxes = () => Promise.all(parts.map((part) => region(page).locator(part).first().boundingBox()));
    await arrange(page).click();
    await button(region(page), 'Ferma').waitFor();
    const before = await boxes();
    await letGo(page);
    await searched(page);
    assert.deepEqual(await boxes(), before);
    await context.close();
  }
});

test('69: the main button of the list casts no shadow for the panel to cut', async () => {
  const { page, context } = await openApp(browser, {
    ...PHONE,
    ...saved([table(1600, 2, 1), table(1900, 1, null)], [group(1, 'Rossi', 2), group(2, 'Villa', 4, { cap: 'no' })], {
      stock: 3,
      maxMoves: 0,
    }),
  });
  await arrange(page).click();
  const shadow = await button(page, 'Cambia e aggiungi Villa').evaluate((b) => getComputedStyle(b).boxShadow);
  // Only the shine and the edge inside, as "Arrivato" in a panel.
  assert.match(shadow, /^([^)]*\)[^,]*inset(, |$)){2}$/);
  await context.close();
});

test('77: a group arrived while searching is asked about with the table it sits at', async () => {
  const { page, context } = await openApp(browser, {
    ...PHONE,
    init: [
      (s) => {
        localStorage.setItem('simSale2', s);
        window.claude = { hot: { snapshot: (read) => (window.live = read) } };
        window.asked = [];
        const send = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (m) {
          if (m.kind) window.asked.push(m.input.tables);
          send.call(this, m);
        };
      },
      saved([], GROUPS, { stock: 30 }).init[1],
    ],
    ...between((data, send) => setTimeout(() => send(data), data.type === 'done' ? 3000 : 0)),
  });
  await arrange(page).click();
  await region(page).waitFor();
  // As marked on another device; touching a table draws the page again.
  await page.evaluate(() => (window.live().res[0].arr = 1230));
  await page.locator('[data-table]').first().focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.asked.length > 1, null, { timeout: 5000 });
  assert.ok(await page.evaluate(() => window.asked[1].some((t) => t.p === 1)));
  await context.close();
});

test('79: after a failed search a later change does not arrange by itself', async () => {
  const { page, context } = await openApp(browser, {
    ...PHONE,
    ...saved([], GROUPS, { stock: 30 }),
    routes: (p) =>
      p.addInitScript(() => {
        const send = Worker.prototype.postMessage;
        // The first question fails: no engine knows this kind.
        Worker.prototype.postMessage = function (m) {
          const fail = m.kind && !window.failed && (window.failed = true);
          send.call(this, fail ? { ...m, kind: 'none' } : m);
        };
      }),
  });
  await arrange(page).click();
  await page.locator('.notice').getByText('Calcolo non riuscito, riprova').waitFor();
  await button(page, 'Opzioni per disporre').click();
  await button(page, 'Un tavolo in più').click();
  await page.waitForTimeout(1500);
  assert.equal((await state(page)).tables.length, 0);
  assert.equal(await region(page).count(), 0);
  await context.close();
});

test('80: "Ferma" in the last half second stops all the same', async () => {
  const { page, context } = await openApp(browser, {
    ...PHONE,
    ...saved([], GROUPS, { stock: 30 }),
    // The end of the search comes right after one more plan, which has to wait.
    ...between((data, send) => {
      if (data.type === 'plan') window.last = data.plan;
      if (data.type === 'done' && !window.ended) {
        window.ended = true;
        send({ type: 'plan', id: data.id, plan: structuredClone(window.last) });
      }
      send(data);
      // Pressed here: a slow computer would miss the half second from outside.
      const stop = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Ferma');
      if (data.type === 'done' && stop) setTimeout(() => stop.click(), 50);
    }),
  });
  await page.evaluate(() => {
    window.asked = 0;
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (m) {
      if (m.kind === 'alternatives') window.asked++;
      send.call(this, m);
    };
  });
  await arrange(page).click();
  await page.waitForFunction(() => window.ended);
  await page.waitForTimeout(1500);
  assert.match(await region(page).innerText(), /Ricerca fermata/);
  assert.equal(await page.evaluate(() => window.asked), 0);
  await context.close();
});

test('81: "Annulla" also takes back what the arrangement said of the groups left out', async () => {
  const check = async (page) => {
    const said = () => page.locator('#section-plan .problem-dot').getAttribute('aria-label');
    await arrange(page).click();
    await searched(page);
    await button(region(page), 'Tieni questa').click();
    await page.waitForFunction(() =>
      /Senza posto|problemi/.test(document.querySelector('#section-plan .problem-dot').ariaLabel),
    );
    await button(page, 'Annulla').click();
    assert.deepEqual(await places(page), []);
    await page.waitForTimeout(500);
    assert.doesNotMatch(await said(), /Senza posto|problemi/);
  };
  const { page, context } = await openApp(browser, { ...PHONE, ...saved([], GROUPS, { stock: 3 }) });
  await check(page);
  await context.close();
  const shared = await together();
  await tab(shared.page, 'Pianta');
  await check(shared.page);
  await shared.close();
});

// Seventeen of eighteen groups have a table, and the last one gets in only if others move.
test('"Disponi i tavoli" proposes who changes table to seat the one left out', async () => {
  const reservations = bookings(EIGHTEEN);
  const tables = standing().map((t, i) => ({ ...t, id: `t${i}` }));
  const state0 = saved(tables, reservations, { stock: 81 });
  const whole = JSON.parse(state0.init[1]);
  const init = [state0.init[0], JSON.stringify({ ...whole, p: WIDE, zones: [[75, 75, 210, 440]] })];
  const { page, context, errors } = await openApp(browser, { ...PHONE, init });
  const before = await places(page);
  const yes = page.getByRole('button', { name: 'Cambia e aggiungi G18', exact: true });
  const no = page.locator('.who-moves').getByRole('button', { name: 'Annulla', exact: true });

  await arrange(page).click();
  await no.click();
  await yes.waitFor({ state: 'detached' });
  assert.deepEqual(await places(page), before);

  await arrange(page).click();
  await yes.click();
  await idle(page);
  const after = await state(page);
  assert.equal(new Set(after.tables.map((t) => t.p).filter((p) => p != null)).size, 18);
  assert.deepEqual(errors, []);
  await context.close();
});

test('when nobody gets a table the card says so and "OK" only closes it', async () => {
  const tables = [table(1600, 2, 1)];
  const res = [group(1, 'Rossi', 4), group(2, 'Bianchi', 8)];
  for (const size of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, { ...size, ...saved(tables, res, { stock: 2 }) });
    await arrange(page).click();
    await searched(page);
    await page.getByText('Nessun posto', { exact: true }).first().waitFor();
    const text = await page.locator('body').innerText();
    assert.doesNotMatch(text, /Tavoli assegnati|Chi aveva un tavolo|Tieni|sulla pianta/);
    const before = await places(page);
    await button(page, 'OK').click();
    await page.getByText('Nessun posto', { exact: true }).first().waitFor({ state: 'detached' });
    assert.deepEqual(await places(page), before);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('who is at the door keeps the table "Disponi" gave, whatever larger group is still to come', async () => {
  const state = await timedState(browser);
  state.tables = [table(1600, 1, 1, { id: 'T1', h: [1, 1] })];
  state.res = [
    group(1, 'Rossi', 2, { d: 180 }),
    group(2, 'Bianchi', 2, { t: '20:15', arr: 1214 }),
    group(3, 'Neri', 8, { t: '22:00' }),
  ];
  state.nid = 9;
  state.sim.stock = 4;
  const { page, context, errors } = await openTimed(browser, { ...PHONE, state, now: at('20:15') });
  await arrange(page).click();
  await searched(page);
  assert.ok((await page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')))).tables.some((t) => t.p === 2));
  assert.deepEqual(errors, []);
  await context.close();
});
