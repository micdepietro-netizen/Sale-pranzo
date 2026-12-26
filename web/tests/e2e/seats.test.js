// The card of the touched table, "Manuale" and the popup "Posti per lato".
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import { faint } from './a11y.kit.mjs';

const { launch, openApp } = browserHelpers;
const screen = (width, height) => ({ viewport: { width, height }, device: { hasTouch: true, isMobile: true } });
const PHONE = screen(412, 915);
const TABLET = screen(1280, 800);
const SMALL = screen(360, 740);

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const at = (x, y, more) => ({ x, y, k: 3, h: [1, 1], p: null, ...more });
const L = at(1550, 800, { sh: 'L', k: 6, a: 2, p: 1 });
const U = at(1550, 800, { sh: 'U', k: 5, a: 2, p: 1 });
const COLOURS = ['giallo', 'viola', 'arancio', 'rosa', 'celeste', 'lime', 'blu', 'marrone'];
const RGB = [
  '242, 185, 0',
  '138, 63, 252',
  '255, 122, 0',
  '255, 79, 163',
  '18, 181, 229',
  '122, 199, 12',
  '23, 70, 200',
  '138, 90, 43',
].map((c) => `rgb(${c})`);

const saved = (tables) => ({
  init: [
    (s) => !localStorage.getItem('simSale2') && localStorage.setItem('simSale2', s),
    JSON.stringify({
      // Chosen seats name the group they were chosen for.
      tables: tables.map((t) => (t.sides ? { of: t.p ?? null, ...t } : t)),
      res: [
        { id: 1, n: 'Rossi', t: '20:30', d: 120, r: '', p: 19 },
        { id: 2, n: 'Bianchi', t: '20:30', d: 120, r: '', p: 4 },
      ],
    }),
  ],
});

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const card = (page) => page.getByRole('dialog').first();
const popup = (page) => page.getByRole('dialog', { name: 'Posti per lato' });
const toggle = (page, name) => card(page).getByRole('switch', { name, exact: true });
const byside = (page) => button(card(page), 'Posti per lato');
const manual = (page) => toggle(page, 'Manuale');
const fix = (page) => card(page).locator('.actions button').nth(1);
const first = async (page) => (await page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')))).tables[0];
const row = (page, i) => popup(page).getByRole('group', { name: `Lato ${COLOURS[i]}` });
const line = (page, i) => popup(page).locator('.seats-rows .row').nth(i);
const number = (page, i) => row(page, i).locator('b').textContent();
const press = async (page, i, what, times = 1) => {
  for (let n = 0; n < times; n++) await button(row(page, i), `${what} un posto`).click();
};
const subtitle = (page) => popup(page).locator('.panel-title p').textContent();

/** The app with these tables, the card of the first one open. */
async function open(options, tables) {
  const app = await openApp(browser, { ...options, ...saved(tables) });
  await app.page.locator('[data-index="0"]').focus();
  await app.page.keyboard.press('Enter');
  await card(app.page).waitFor();
  return app;
}
async function end({ context, errors }) {
  assert.deepEqual(errors, []);
  await context.close();
}

test('the card: drawing, shape, the measures on two lines, the switches, the actions', async () => {
  for (const options of [PHONE, TABLET]) {
    const app = await open(options, [L]);
    const { page } = app;
    const parts = await card(page)
      .locator('.panel-content > *')
      .evaluateAll((all) => all.map((e) => e.className));
    const column = ['art-box', 'segmented', 'card sizes', 'card', 'actions'];
    // A tablet draws the table beside the column, and keeps the actions at its bottom.
    assert.deepEqual(parts, options === TABLET ? column.slice(1, -1) : column);
    assert.equal(await card(page).locator('.art').count(), 1);
    assert.equal(await card(page).locator('.actions button').count(), 4);
    assert.equal(await card(page).locator('.sizes-line').count(), 2);
    assert.match(await card(page).getByRole('group', { name: 'Moduli' }).locator('b').textContent(), /^6 Moduli/);
    assert.equal(await card(page).getByRole('group', { name: 'Braccio' }).locator('b').textContent(), '2 Braccio');
    const names = await card(page).locator('.panel-content .card:not(.sizes) .row-text').allTextContents();
    assert.deepEqual(names, [
      'Sedie anche sul lato interno',
      'Capotavola a sinistra',
      'Capotavola a destra',
      'Manuale',
      'Posti per lato',
    ]);

    // A line keeps the same card: only the buttons of the arm, which it has not, are off.
    await card(page).getByRole('radio', { name: 'In linea' }).click();
    const off = () =>
      card(page)
        .locator('.panel-content > :not(.art-box) [aria-disabled="true"]')
        .evaluateAll((all) =>
          all.map((e) => e.closest('.stepper')?.getAttribute('aria-label') ?? e.textContent.trim()),
        );
    assert.deepEqual(await card(page).locator('.panel-content .card:not(.sizes) .row-text').allTextContents(), names);
    const arm = card(page).getByRole('group', { name: 'Braccio' });
    assert.equal(await arm.locator('b').textContent(), '0 Braccio');
    assert.deepEqual(await off(), ['Braccio', 'Braccio', 'Posti per lato']);
    await button(arm, 'Aggiungi un modulo').click({ force: true });
    assert.deepEqual([(await first(page)).sh, (await first(page)).a], ['I', 0]);
    await button(card(page), 'Verticale').click();
    assert.equal(await button(card(page), 'Verticale').getAttribute('aria-pressed'), 'true');
    await card(page).getByRole('radio', { name: 'A U' }).click();
    assert.equal(await card(page).getByRole('group', { name: 'Bracci', exact: true }).count(), 1);
    await end(app);
  }
});

test('"Manuale" off: the row by side cannot be used; on: the other switches cannot', async () => {
  for (const options of [PHONE, TABLET]) {
    const app = await open(options, [L]);
    const { page } = app;
    const others = ['Sedie anche sul lato interno', 'Capotavola a sinistra', 'Capotavola a destra'];
    assert.equal(await byside(page).getAttribute('aria-disabled'), 'true');
    await byside(page).click({ force: true });
    assert.equal(await popup(page).count(), 0);
    assert.equal(await card(page).locator('.art button').count(), 2);
    assert.equal(await card(page).locator('.art .side').count(), 0);
    const before = await first(page);

    await manual(page).click();
    assert.equal(await byside(page).getAttribute('aria-disabled'), null);
    for (const name of others) {
      assert.equal(await toggle(page, name).getAttribute('aria-disabled'), 'true', name);
      await toggle(page, name).click({ force: true });
    }
    const now = await first(page);
    assert.deepEqual([now.h, now.in, now.manual, now.lock], [before.h, before.in, 1, undefined], 'nothing chosen yet');
    assert.equal(await card(page).locator('.art button').count(), 0, 'heads are not tapped');
    assert.equal(await card(page).locator('.art.manual .side').count(), 6);
    assert.equal(await card(page).locator('.art text').textContent(), '480 cm');
    await manual(page).click();
    assert.equal((await first(page)).manual, undefined);
    assert.equal(await card(page).locator('.art.manual').count(), 0);
    await end(app);
  }
});

test('each side has its colour, on its chairs too, and the edges touch at every corner', async () => {
  for (const [table, sides] of [
    [L, 6],
    [U, 8],
  ]) {
    const app = await open(PHONE, [{ ...table, manual: 1, sides: Array(sides).fill(null) }]);
    const { page } = app;
    for (const where of ['card', 'popup']) {
      if (where === 'popup') await byside(page).click();
      const art = where === 'card' ? card(page) : popup(page);
      await art.locator('.art .side').first().waitFor({ state: 'attached' });
      const lines = await art.locator('.art .side').evaluateAll((all) =>
        all.map((e) => ({
          ends: [
            [e.x1.baseVal.value, e.y1.baseVal.value],
            [e.x2.baseVal.value, e.y2.baseVal.value],
          ].map(String),
          color: getComputedStyle(e).stroke,
          cap: getComputedStyle(e).strokeLinecap,
        })),
      );
      assert.equal(lines.length, sides, `${where} ${sides}`);
      assert.deepEqual(
        lines.map((l) => l.color),
        RGB.slice(0, sides),
      );
      assert.ok(lines.every((l) => l.cap === 'square'));
      // A closed outline: every end of an edge is the end of one other edge.
      const ends = lines.flatMap((l) => l.ends);
      for (const end of ends) assert.equal(ends.filter((e) => e === end).length, 2, end);
      const chairs = await art
        .locator('.art .chair')
        .evaluateAll((all) => all.map((e) => [+e.dataset.side, getComputedStyle(e).stroke]));
      assert.ok(chairs.length > sides);
      for (const [side, color] of chairs) assert.equal(color, RGB[side]);
    }
    const names = await popup(page).locator('.seats-rows .row-text > span').allTextContents();
    assert.deepEqual(
      names,
      COLOURS.slice(0, sides).map((c) => `Lato ${c}`),
    );
    await end(app);
  }
});

test('nothing is written until OK; then the numbers, the lock, and one step of undo', async () => {
  for (const options of [PHONE, TABLET]) {
    const app = await open(options, [{ ...L, manual: 1, sides: Array(6).fill(null) }]);
    const { page } = app;
    const before = await first(page);
    await byside(page).click();
    assert.equal(await popup(page).locator('.badge').textContent(), 'Q1');
    const start = Number(await number(page, 0));
    const seats = Number((await subtitle(page)).match(/^Rossi, (\d+) posti$/)[1]);
    assert.equal(await line(page, 0).locator('small').textContent(), '80 cm');
    await press(page, 0, 'Aggiungi', 2);
    assert.equal(await number(page, 0), String(start + 2));
    assert.equal(await subtitle(page), `Rossi, ${seats + 2} posti`);
    assert.equal(await line(page, 0).locator('small').textContent(), `${Math.round(480 / (start + 2))} cm`);
    assert.equal(await popup(page).locator('.art .chair[data-side="0"]').count(), start + 2);
    // A side without seats says no centimeters.
    await press(page, 5, 'Togli');
    assert.equal(await line(page, 5).locator('small').count(), 0);
    assert.equal(await button(row(page, 5), 'Togli un posto').getAttribute('aria-disabled'), 'true');
    assert.deepEqual(await first(page), before);

    await button(popup(page), 'OK').click();
    await popup(page).waitFor({ state: 'detached' });
    const now = await first(page);
    assert.deepEqual([now.sides, now.manual, now.lock], [[start + 2, null, null, null, null, 0], 1, 1]);
    assert.match(await card(page).locator('.panel-title p').textContent(), new RegExp(`${seats + 1} posti`));
    assert.equal(await byside(page).evaluate((e) => e === document.activeElement), true, 'the focus comes back');

    await button(page, 'Annulla').click();
    const undone = await first(page);
    assert.deepEqual([undone.sides, undone.lock], [before.sides, undefined]);
    await end(app);
  }
});

test('a number that is the normal one again is not a choice, and no change writes nothing', async () => {
  const app = await open(PHONE, [{ ...L, manual: 1, sides: [9, null, null, null, null, null] }]);
  const { page } = app;
  const before = await first(page);
  await byside(page).click();
  assert.equal(await number(page, 0), '9');
  await press(page, 1, 'Aggiungi');
  await press(page, 1, 'Togli');
  await button(popup(page), 'OK').click();
  await popup(page).waitFor({ state: 'detached' });
  assert.deepEqual(await first(page), before);
  assert.equal(await button(page, 'Annulla').isDisabled(), true);

  await byside(page).click();
  await press(page, 0, 'Togli', 3);
  await button(popup(page), 'OK').click();
  assert.deepEqual((await first(page)).sides, Array(6).fill(null), 'six is what fits there');
  await end(app);
});

test('X, Escape and the back key of the phone leave the numbers of before', async () => {
  const app = await open(PHONE, [{ ...L, manual: 1, sides: Array(6).fill(null) }]);
  const { page } = app;
  const before = await first(page);
  const ways = [
    () => button(popup(page), 'Chiudi').click(),
    () => page.keyboard.press('Escape'),
    async () => assert.equal(await page.evaluate(() => window.appBack()), true),
  ];
  for (const leave of ways) {
    await byside(page).click();
    const start = await number(page, 0);
    await press(page, 0, 'Aggiungi');
    await leave();
    await popup(page).waitFor({ state: 'detached' });
    assert.equal(await card(page).count(), 1, 'the card stays');
    assert.deepEqual(await first(page), before);
    await byside(page).click();
    assert.equal(await number(page, 0), start);
    await button(popup(page), 'Chiudi').click();
  }
  await end(app);
});

test('"Manuale" off and on: the numbers come back and the table is fixed again', async () => {
  const app = await open(PHONE, [{ ...L, manual: 1, sides: [8, null, null, null, null, null], lock: 1 }]);
  const { page } = app;
  await manual(page).click();
  let now = await first(page);
  assert.deepEqual([now.manual, now.sides[0], now.lock], [undefined, 8, 1], 'off does not take "Fissa" off');
  await fix(page).click();
  assert.equal((await first(page)).lock, 0);
  await manual(page).click();
  now = await first(page);
  assert.deepEqual([now.manual, now.sides[0], now.lock], [1, 8, 1]);
  assert.equal(await card(page).locator('.art .chair[data-side="0"]').count(), 8);
  await fix(page).click();
  assert.deepEqual([(await first(page)).lock, (await first(page)).manual], [0, 1]);
  await end(app);
});

test('a side against another table is gray and cannot be changed; its number is kept', async () => {
  // Under the first, along the whole of its lower side.
  const app = await open(PHONE, [at(1600, 800, { manual: 1, sides: [null, 9, null, null] }), at(1600, 880, {})]);
  const { page } = app;
  await byside(page).click();
  assert.equal(await number(page, 1), '0');
  assert.match(await line(page, 1).getAttribute('class'), /blocked/);
  assert.equal(await line(page, 1).locator('small').count(), 0);
  for (const name of ['Togli un posto', 'Aggiungi un posto'])
    assert.equal(await button(row(page, 1), name).getAttribute('aria-disabled'), 'true');
  await button(row(page, 1), 'Aggiungi un posto').click({ force: true });
  assert.equal(await number(page, 1), '0');
  await press(page, 0, 'Aggiungi');
  await button(popup(page), 'OK').click();
  assert.deepEqual((await first(page)).sides.slice(0, 2), [4, 9]);
  await end(app);
});

test('the two mirrors are pressed when on, and the numbers stay on their side', async () => {
  const app = await open(PHONE, [{ ...L, manual: 1, sides: [8, null, null, null, null, 2] }]);
  const { page } = app;
  const vertical = button(card(page), 'Verticale');
  const horizontal = button(card(page), 'Orizzontale');
  const pressed = async () => [
    await vertical.getAttribute('aria-pressed'),
    await horizontal.getAttribute('aria-pressed'),
  ];
  const heads = () =>
    card(page)
      .locator('.art .side')
      .evaluateAll((all) => all.map((e) => [e.x1.baseVal.value, e.y1.baseVal.value]));
  assert.deepEqual(await pressed(), ['false', 'false']);
  const [yellow] = await heads();
  await vertical.click();
  assert.deepEqual(await pressed(), ['true', 'false']);
  assert.ok((await heads())[0][1] > yellow[1], 'the long side goes below');
  await horizontal.click();
  assert.deepEqual(await pressed(), ['true', 'true']);
  assert.deepEqual((await first(page)).sides, [8, null, null, null, null, 2]);
  assert.equal(await card(page).locator('.art .chair[data-side="0"]').count(), 8);
  await vertical.click();
  await horizontal.click();
  assert.deepEqual(await pressed(), ['false', 'false']);
  await end(app);
});

test('another shape drops "Manuale" and the numbers, not the lock', async () => {
  const app = await open(TABLET, [{ ...L, manual: 1, sides: [8, null, null, null, null, null], lock: 1 }]);
  const { page } = app;
  await card(page).getByRole('radio', { name: 'In linea' }).click();
  const now = await first(page);
  assert.deepEqual([now.manual, now.sides, now.lock], [undefined, undefined, 1]);
  assert.equal(await manual(page).getAttribute('aria-checked'), 'false');
  await end(app);
});

test('a number kept pressed goes on', async () => {
  const app = await open(PHONE, [{ ...L, manual: 1, sides: Array(6).fill(null) }]);
  const { page } = app;
  await byside(page).click();
  const start = Number(await number(page, 0));
  await button(row(page, 0), 'Aggiungi un posto').hover();
  await page.mouse.down();
  await page.waitForTimeout(900);
  await page.mouse.up();
  assert.ok(Number(await number(page, 0)) >= start + 3);
  await end(app);
});

test('the whole card fits without scrolling on a phone and on a tablet', async () => {
  for (const options of [PHONE, TABLET]) {
    for (const [table, sides] of [
      [L, 6],
      [U, 8],
    ]) {
      const app = await open(options, [{ ...table, sides: Array(sides).fill(null) }]);
      const { page } = app;
      const fits = () =>
        card(page)
          .locator('.panel-body')
          .evaluate((e) => e.scrollHeight <= e.clientHeight);
      assert.ok(await fits(), `off, ${sides} sides, ${options.viewport.width}`);
      await manual(page).click();
      assert.ok(await fits(), `on, ${sides} sides, ${options.viewport.width}`);
      await end(app);
    }
  }
});

test('the popup of a U: OK stays in sight while the eight rows scroll, on a small screen too', async () => {
  for (const options of [SMALL, screen(960, 600), PHONE]) {
    const app = await open(options, [{ ...U, manual: 1, sides: Array(8).fill(null) }]);
    const { page } = app;
    await byside(page).click();
    const ok = button(popup(page), 'OK');
    // The sheet grows once the drawing has its size.
    await popup(page).locator('.art svg').waitFor();
    const where = await ok.boundingBox();
    assert.ok(where.y + where.height <= options.viewport.height);
    await button(row(page, 7), 'Aggiungi un posto').click();
    assert.deepEqual(await ok.boundingBox(), where);
    await end(app);
  }
});

test('large text cuts nothing of the card and of the popup; dark colours stay readable', async () => {
  for (const options of [SMALL, PHONE, TABLET, screen(960, 600)]) {
    const device = { ...options.device, colorScheme: 'dark' };
    const app = await open({ ...options, device }, [{ ...U, manual: 1, sides: Array(8).fill(null) }]);
    const { page } = app;
    await byside(page).click();
    assert.deepEqual(await faint(page), []);
    await page.evaluate(() => (document.documentElement.style.fontSize = '130%'));
    await page.waitForTimeout(200);
    const wider = await page.evaluate(() =>
      [...document.querySelectorAll('.seats, .seats-body, .seats-rows, .seats .row, .panel-body, .sizes-line')]
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.className),
    );
    assert.deepEqual(wider, [], `${options.viewport.width}`);
    const ok = await button(popup(page), 'OK').boundingBox();
    assert.ok(ok.y + ok.height <= options.viewport.height);
    await end(app);
  }
});

test('the minus and plus of the card and of the popup are wide enough for a finger', async () => {
  for (const options of [SMALL, PHONE, TABLET, screen(960, 600)]) {
    const app = await open(options, [{ ...U, manual: 1, sides: Array(8).fill(null) }]);
    const { page } = app;
    const sizes = (scope, least) =>
      scope
        .locator('.stepper .round')
        .evaluateAll(
          (all, least) => all.map((e) => [e.offsetWidth, e.offsetHeight]).filter(([w, h]) => w < least || h < 34),
          least,
        );
    // The narrow panel of a small tablet draws them narrower, for Moduli and Braccio to
    // stand side by side; what the finger gets stays 44.
    assert.deepEqual(await sizes(card(page), options.viewport.width === 960 ? 36 : 40), []);
    const finger = await card(page)
      .locator('.stepper .round')
      .evaluateAll((all) =>
        all.map((e) => {
          const after = getComputedStyle(e, '::after');
          return e.offsetWidth - parseFloat(after.left) - parseFloat(after.right);
        }),
      );
    assert.ok(
      finger.every((w) => w >= 44),
      `${finger}`,
    );
    await byside(page).click();
    assert.deepEqual(await sizes(popup(page), 40), []);
    await end(app);
  }
});

const give = async (page, name) => {
  await button(card(page), 'Gruppo').click();
  await card(page)
    .getByRole('button', { name: new RegExp('^' + name) })
    .click();
};

test('given to another group, or to "Nessuna", the table has normal seats again and stays fixed', async () => {
  for (const [name, group] of [
    ['Bianchi', 2],
    ['Nessuna', null],
  ]) {
    const app = await open(PHONE, [{ ...L, manual: 1, sides: [11, null, null, null, null, null], lock: 1 }]);
    const { page } = app;
    assert.equal(await card(page).locator('.art .chair[data-side="0"]').count(), 11);
    await give(page, name);
    const now = await first(page);
    assert.deepEqual([now.p, now.manual, now.sides, now.lock], [group, undefined, undefined, 1], name);
    assert.equal(await manual(page).getAttribute('aria-checked'), 'false');
    await manual(page).click();
    assert.equal(await card(page).locator('.art .chair[data-side="0"]').count(), 6, 'what fits there');
    await end(app);
  }
});

test('seats chosen on a free table stay for the group put there', async () => {
  const app = await open(PHONE, [{ ...L, p: null, manual: 1, sides: Array(6).fill(null) }]);
  const { page } = app;
  await byside(page).click();
  await press(page, 0, 'Aggiungi', 5);
  assert.match(await subtitle(page), /^\d+ posti$/);
  await button(popup(page), 'OK').click();
  await give(page, 'Rossi');
  const now = await first(page);
  assert.deepEqual([now.p, now.manual, now.sides[0]], [1, 1, 11]);
  assert.equal(await card(page).locator('.art .chair[data-side="0"]').count(), 11);
  await end(app);
});

test('a side covered in part shows the centimeters of its free stretch for each seat', async () => {
  // Under the first module of the lower side.
  const app = await open(PHONE, [
    at(1600, 800, { manual: 1, sides: [null, null, null, null] }),
    at(1600, 880, { k: 1 }),
  ]);
  const { page } = app;
  await byside(page).click();
  assert.equal(await number(page, 1), '2');
  assert.equal(await line(page, 1).locator('small').textContent(), '80 cm');
  await press(page, 1, 'Aggiungi');
  assert.equal(await line(page, 1).locator('small').textContent(), '53 cm');
  await end(app);
});

test('OK keeps the stored number of a side nobody touched, also when it is the normal one', async () => {
  // Eight on a line of eight modules: what fits there, chosen when it was shorter.
  const app = await open(PHONE, [at(1550, 800, { k: 8, manual: 1, sides: [8, null, null, null] })]);
  const { page } = app;
  await byside(page).click();
  await press(page, 1, 'Aggiungi');
  await button(popup(page), 'OK').click();
  assert.deepEqual((await first(page)).sides, [8, 9, null, null]);
  await button(card(page).getByRole('group', { name: 'Moduli' }), 'Aggiungi un modulo').click();
  assert.equal(await card(page).locator('.art .chair[data-side="0"]').count(), 8);
  await end(app);
});

test('a phone held sideways keeps the rows of the popup usable, and OK in sight', async () => {
  for (const options of [screen(740, 360), screen(915, 412)]) {
    const app = await open(options, [{ ...U, manual: 1, sides: Array(8).fill(null) }]);
    const { page } = app;
    await byside(page).click();
    await popup(page).locator('.art svg').waitFor();
    const height = await popup(page)
      .locator('.seats-rows')
      .evaluate((e) => e.clientHeight);
    assert.ok(height >= 150, `${options.viewport.width}: ${height} px of rows`);
    const ok = await button(popup(page), 'OK').boundingBox();
    assert.ok(ok.y >= 0 && ok.y + ok.height <= options.viewport.height);
    await button(row(page, 7), 'Aggiungi un posto').click();
    await end(app);
  }
});

test('nothing shows through the popup, and a blocked row is gray with its number', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const options = { ...PHONE, device: { ...PHONE.device, colorScheme } };
    const app = await open(options, [at(1600, 800, { manual: 1, sides: [null, 9, null, null] }), at(1600, 880, {})]);
    const { page } = app;
    await byside(page).click();
    const ground = await popup(page).evaluate((e) => getComputedStyle(e).backgroundColor);
    assert.match(ground, /^rgb\(/, `solid in ${colorScheme}: ${ground}`);
    const dim = (i) =>
      line(page, i)
        .locator('b')
        .evaluate((e) => +getComputedStyle(e).opacity);
    assert.deepEqual([await dim(0), await dim(1)], [1, 0.55]);
    await end(app);
  }
});

test('"Manuale" does not move the card under the finger', async () => {
  for (const options of [PHONE, TABLET]) {
    for (const table of [L, U]) {
      const app = await open(options, [table]);
      const { page } = app;
      // The sheet measures itself once the drawing has its size.
      await card(page).locator('.art svg').waitFor();
      await page.waitForTimeout(300);
      const before = await manual(page).boundingBox();
      await manual(page).click();
      await page.waitForTimeout(300);
      assert.deepEqual(await manual(page).boundingBox(), before, `${options.viewport.width}`);
      await end(app);
    }
  }
});

test('the focus ring of the last button of each line is whole', async () => {
  for (const options of [PHONE, TABLET]) {
    const app = await open(options, [L]);
    const { page } = app;
    for (const name of ['Orizzontale', 'Aggiungi un modulo']) {
      const target = button(card(page), name).last();
      await target.focus();
      // As the keys leave it.
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      const cut = await target.evaluate((e) => {
        const style = getComputedStyle(e);
        const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
        const box = e.closest('.sizes-line');
        // inset(-4px -5px): the sides are the second length, or the only one.
        const [top, side = top] = getComputedStyle(box)
          .clipPath.match(/-?[\d.]+(?=px)/g)
          .map(Number);
        const room = box.getBoundingClientRect().right - side - e.getBoundingClientRect().right;
        return { ring, room, matches: e.matches(':focus-visible') };
      });
      assert.ok(cut.matches && cut.room >= cut.ring, `${name}: ${JSON.stringify(cut)}`);
    }
    await end(app);
  }
});
