// The checks: distances on the plan, the capsule, the list of problems, the road.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { fingers, idle, keepPlan, launch, openApp } = browserHelpers;

const PHONE = { viewport: { width: 412, height: 892 }, device: { hasTouch: true, isMobile: true } };
const SMALL = { viewport: { width: 360, height: 740 }, device: { hasTouch: true, isMobile: true } };
const NARROW = { viewport: { width: 1000, height: 600 }, device: { hasTouch: true, isMobile: true } };
const TABLET = { viewport: { width: 1280, height: 800 }, device: { hasTouch: true, isMobile: true } };

let browser;
before(async () => {
  // The view is tested with a strip of plan over the sheet: see browser.cjs.
  browser = Object.assign(await launch(), { shortSheet: true });
});
after(async () => {
  await browser.close();
});

const saved = (state) => ({ init: [(s) => localStorage.setItem('simSale2', s), JSON.stringify(state)] });
const at = (x, y, o) => ({ x, y, k: 2, h: [1, 1], p: null, ...o });
const groups = (res) => res.map((r, i) => ({ id: i + 1, t: '20:30', d: 120, r: '', ...r }));
const plan = (tables, res = [], o = {}) => saved({ tables, res: groups(res), ...o });
/** Two tables of Quadrata with 45 cm between their chairs, then 20. */
const NEAR = [at(1600, 800), at(1600 + 160 + 90 + 45, 800)];

const table = (page, id) => page.locator(`[data-table="${id}"]`);
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const capsule = (page) => page.locator('.evening-name');
const dot = (page) => page.locator('#section-plan .problem-dot');
/** What the dot says to screen readers. */
const spoken = (page) => dot(page).getAttribute('aria-label');
const road = (page) => button(page, 'Mostra passaggi e distanze');
const distances = (page) => page.getByRole('group', { name: 'Distanze' }).locator('text');
const written = (page) => distances(page).allTextContents();
const checks = (page) => page.locator('[aria-label="Controlli"]');
const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
const frame = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 30))));
const settled = async (page) => {
  await frame(page);
  await page.waitForFunction(() => document.getAnimations().every((a) => a.animationName === 'problem-pulse'));
};
/** The image of the passages is built, other than the one of before. */
const painted = async (page, before = '') => {
  await page.waitForFunction((old) => {
    const image = document.querySelector('.plan .passages');
    return image && !image.classList.contains('stale') && image.getAttribute('href') !== old;
  }, before);
  await settled(page);
};
const center = (box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

/** Selects the table and moves it by dx centimeters with the arrow keys. */
async function nudge(page, id, dx) {
  await table(page, id).focus();
  await page.keyboard.press('Enter');
  await table(page, id).focus();
  for (let i = 0; i < Math.abs(dx) / 25; i++) await page.keyboard.press(`Shift+Arrow${dx > 0 ? 'Right' : 'Left'}`);
  await page.keyboard.press('Escape');
  await settled(page);
}

/** Every table is on screen and no control covers it. */
async function clear(page, ids) {
  const hidden = await page.evaluate((ids) => {
    const controls = [...document.querySelectorAll('.glass, .legend')].filter((e) => e.checkVisibility());
    return ids.filter((id) => {
      const t = document.querySelector(`[data-table="${id}"] .top`).getBoundingClientRect();
      if (t.left < 0 || t.top < 0 || t.right > innerWidth || t.bottom > innerHeight) return true;
      return controls.some((c) => {
        const b = c.getBoundingClientRect();
        return t.left < b.right && t.right > b.left && t.top < b.bottom && t.bottom > b.top;
      });
    });
  }, ids);
  assert.deepEqual(hidden, []);
}

async function overlapping(page) {
  return distances(page).evaluateAll((all) => {
    const boxes = all.map((e) => [e.textContent, e.getBoundingClientRect()]);
    return boxes.flatMap(([a, p], i) =>
      boxes
        .slice(i + 1)
        .filter(([, q]) => p.left < q.right && p.right > q.left && p.top < q.bottom && p.bottom > q.top)
        .map(([b]) => `${a} ${b}`),
    );
  });
}

test('at first opening no distance is written and the passages are fine', async () => {
  for (const o of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, o);
    assert.deepEqual(await written(page), []);
    assert.match(await spoken(page), /Passaggi rispettati/);
    assert.equal(await road(page).getAttribute('aria-pressed'), 'false');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('a passage too narrow is written, marks both tables and names them in the capsule', async () => {
  for (const o of [PHONE, SMALL, TABLET]) {
    const { page, context, errors } = await openApp(browser, { ...o, ...plan(NEAR) });
    assert.match(await spoken(page), /Passaggi rispettati/);
    await nudge(page, 'Q2', -25);
    assert.deepEqual(await written(page), ['20']);
    assert.match(await spoken(page), /Q1 e Q2: solo 20 cm/);
    assert.equal(await dot(page).textContent(), '1');
    for (const id of ['Q1', 'Q2']) {
      assert.match(await table(page, id).getAttribute('aria-label'), /problema: solo 20 cm/);
      assert.match(await table(page, id).getAttribute('class'), /\bbad\b/);
    }
    // Away from the two tables, then the list of the dot brings them back.
    await page.mouse.move(200, 400);
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -200);
    await settled(page);
    await dot(page).click();
    await checks(page)
      .getByRole('button', { name: /solo 20 cm/ })
      .click();
    await settled(page);
    // On a tablet the list stays beside the plan.
    if (o === TABLET) await button(checks(page), 'Chiudi').click();
    await settled(page);
    await clear(page, ['Q1', 'Q2']);
    assert.equal(await page.locator('[data-table][aria-pressed="true"]').count(), 0);
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('the touched table shows its distances, and a drag keeps them up to date', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...plan(NEAR) });
  await road(page).click();
  await settled(page);
  const image = page.locator('.plan .passages');
  await painted(page);
  const shown = await image.getAttribute('href');
  assert.match(shown, /^data:image\/png/);
  const from = center(await table(page, 'Q1').locator('.top').boundingBox());
  const touch = await fingers(page);
  await touch.tap(from);
  await settled(page);
  assert.ok((await written(page)).includes('45'));
  const start = center(await table(page, 'Q1').locator('.top').boundingBox());
  await touch.start(start);
  await touch.move({ x: start.x, y: start.y + 30 });
  await touch.move({ x: start.x, y: start.y + 60 });
  await settled(page);
  assert.equal(await image.getAttribute('href'), shown, 'not computed during a drag');
  assert.equal(await image.evaluate((e) => getComputedStyle(e).opacity), '0');
  await touch.end();
  await painted(page, shown);
  assert.equal(await image.evaluate((e) => getComputedStyle(e).opacity), '1');
  assert.notEqual(await image.getAttribute('href'), shown);
  assert.deepEqual(errors, []);
  await context.close();
});

test('during a drag the capsule is not announced', async () => {
  const { page, context, errors } = await openApp(browser, { ...TABLET, ...plan(NEAR) });
  const said = () => page.locator('.top-row [role="status"]').textContent();
  assert.equal(await said(), 'Passaggi rispettati');
  const a = center(await table(page, 'Q2').locator('.top').boundingBox());
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x - 10, a.y, { steps: 5 });
  await settled(page);
  assert.match(await spoken(page), /solo \d+ cm/);
  assert.equal(await said(), 'Passaggi rispettati');
  await page.mouse.up();
  await settled(page);
  assert.match(await said(), /solo \d+ cm/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('with several problems the capsule shows their number and opens the list', async () => {
  const tables = [at(1600 + 160 + 90 + 20, 800), at(1600, 800), at(1600, 1300, { p: 1 }), at(1950, 1300, { p: 1 })];
  const res = [
    { n: 'Rossi <b>', p: 8 },
    { n: 'Verdi', p: 60 },
  ];
  for (const o of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, { ...o, ...plan(tables, res) });
    assert.match(await spoken(page), /[2-9] problemi/);
    assert.match(await dot(page).textContent(), /^[2-9]$/);
    await dot(page).click();
    await settled(page);
    const list = checks(page);
    const text = await list.textContent();
    assert.match(text, /Q\d e Q\d: solo 20 cm di passaggio/);
    assert.match(text, /Senza tavolo assegnato: Verdi/);
    if (o === PHONE) assert.match(text, /Coperti\d+Tavoli4Moduli8/);
    else assert.doesNotMatch(text, /Coperti/);
    // A row about two tables moves the view to them.
    await page.mouse.move(100, 400);
    await list.getByRole('button', { name: /solo 20 cm/ }).click();
    await settled(page);
    assert.equal(await checks(page).count(), o === PHONE ? 0 : 1);
    await clear(
      page,
      await page.locator('[data-table].bad').evaluateAll((all) => all.map((e) => e.dataset.table).slice(0, 2)),
    );
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('the list also says what is not a problem, and closes with another section', async () => {
  const res = [
    { n: 'Rossi', p: 12 },
    { n: 'Verdi', p: 3 },
    { n: 'Neri', p: 70 },
  ];
  const tables = [at(1600, 800, { p: 1, pp: 6 }), at(1600, 1300, { p: 1, pp: 6 })];
  const { page, context, errors } = await openApp(browser, { ...TABLET, ...plan(tables, res) });
  await dot(page).click();
  assert.match(await checks(page).textContent(), /Senza tavolo assegnato: Verdi, Neri/);
  await page.getByRole('tab', { name: 'Serata' }).click();
  await page.getByRole('tab', { name: 'Pianta' }).click();
  assert.equal(await checks(page).count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

/** Lets the app arrange one group too large for a table, which it says as a note. */
async function arrange(page) {
  await button(page, 'Disponi i tavoli').first().click();
  await idle(page);
  await keepPlan(page);
  await settled(page);
}
const LARGE = [{ n: 'Rossi', p: 40 }];
/** "Disponi i tavoli" needs the number of tables. */
const STOCK = { sim: { stock: 70 } };
test('the dot says the notes to screen readers, and opens the list with them', async () => {
  for (const o of [PHONE, SMALL, NARROW, TABLET]) {
    const { page, context, errors } = await openApp(browser, { ...o, ...plan([], LARGE, STOCK) });
    await arrange(page);
    assert.equal(await spoken(page), 'Passaggi rispettati, 1 nota');
    assert.equal(await dot(page).textContent(), '');
    await dot(page).click();
    await settled(page);
    const text = await checks(page).textContent();
    assert.match(text, /Passaggi rispettati.*Da sapere.*Rossi \(40 persone\) diviso in \d tavoli/s);
    assert.equal(await page.getByRole('tab', { name: 'Pianta' }).getAttribute('aria-selected'), 'true');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

/** Opens the app with one problem, the small group without its table, and one note. */
async function problemAndNote(o) {
  const res = [...LARGE, { n: 'Verdi', p: 3 }];
  const opened = await openApp(browser, { ...o, ...plan([], res, STOCK) });
  const { page } = opened;
  await arrange(page);
  await page.locator('[data-table][aria-label*="Verdi"]').focus();
  await page.keyboard.press('Enter');
  // The panel it opens takes the focus.
  await settled(page);
  await page.locator('[data-table][aria-label*="Verdi"]').focus();
  await page.keyboard.press('Delete');
  await settled(page);
  assert.match(await spoken(page), /Senza tavolo: Verdi/);
  return opened;
}

test('with one problem and a note the dot opens the list: problems, notes, totals', async () => {
  const { page, context, errors } = await problemAndNote(PHONE);
  await dot(page).click();
  await settled(page);
  const list = checks(page);
  assert.match(await list.textContent(), /^Controlli.*Problemi.*Verdi.*Da sapere.*diviso in.*Coperti/s);
  // The sign of the problem has the red of the dot, in the place of the sign of a note.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const look = (e) =>
    e.evaluate((x) => {
      const { backgroundColor, color, borderRadius } = getComputedStyle(x);
      return [x.textContent, backgroundColor, color, borderRadius];
    });
  const sign = list.locator('.row', { hasText: 'Verdi' }).locator('.icon');
  const note = list.locator('.row', { hasText: 'diviso in' }).locator('.icon');
  assert.equal((await look(sign.locator('.alert-mark')))[1], (await look(dot(page).locator('i')))[1]);
  const place = (e) =>
    e.evaluate((x) => {
      const [box, row] = [x, x.parentElement].map((y) => y.getBoundingClientRect());
      const range = document.createRange();
      range.selectNodeContents(x.parentElement.querySelector('.row-text'));
      const [line] = range.getClientRects();
      // Beside the first line, whether the words take one or two.
      const off = box.top + box.height / 2 - (line.top + line.height / 2);
      return [box.width, box.height, box.left - row.left, Math.abs(off) < 1];
    });
  assert.deepEqual(await place(sign), await place(note));
  assert.deepEqual(errors, []);
  await context.close();
});

/** The letters of a title and its distances from the boxes above and under it. */
const titleLook = (title) =>
  title.evaluate((e) => {
    const { color, fontSize, fontWeight, lineHeight } = getComputedStyle(e);
    const box = e.getBoundingClientRect();
    const above = Math.round(box.top - e.previousElementSibling.getBoundingClientRect().bottom);
    const under = Math.round(e.nextElementSibling.getBoundingClientRect().top - box.bottom);
    return { color, fontSize, fontWeight, lineHeight, above, under };
  });

for (const [device, o, colorScheme] of [
  ['phone', PHONE, 'light'],
  ['tablet', TABLET, 'dark'],
])
  test(`the title of a group in "Controlli" is as in Riepilogo: ${device}, ${colorScheme}`, async () => {
    const { page, context, errors } = await problemAndNote({ ...o, device: { ...o.device, colorScheme } });
    await dot(page).click();
    await settled(page);
    const titles = checks(page).locator('h3');
    assert.deepEqual(await titles.allTextContents(), ['Problemi', 'Da sapere']);
    const letters = await titles.evaluateAll((all) =>
      all.map((e) => {
        const { color, fontSize, fontWeight } = getComputedStyle(e);
        return [color, fontSize, fontWeight].join();
      }),
    );
    assert.equal(letters[0], letters[1]);
    const shown = await titleLook(titles.last());
    if (o === PHONE) await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'Serata', exact: true }).click();
    await page.getByRole('radio', { name: 'Riepilogo', exact: true }).click();
    await settled(page);
    assert.deepEqual(shown, await titleLook(page.locator('.summary h3', { hasText: 'Orari e tempi' })));
    assert.deepEqual(errors, []);
    await context.close();
  });

test('the date opens the saved evenings, with a problem too', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...plan(NEAR) });
  await nudge(page, 'Q2', -25);
  await capsule(page).click();
  assert.equal(await page.getByRole('tab', { name: 'Altro' }).getAttribute('aria-selected'), 'true');
  assert.deepEqual(errors, []);
  await context.close();
});

test('the dot is green and empty, or red with a calm pulse, still with reduced motion', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...plan(NEAR) });
  const look = () =>
    dot(page)
      .locator('i')
      .evaluate((e) => {
        const { backgroundColor, animationName, animationDuration } = getComputedStyle(e);
        return { text: e.textContent, backgroundColor, animationName, animationDuration };
      });
  const green = await look();
  assert.deepEqual([green.text, green.animationName], ['', 'none']);
  const sizes = [await dot(page).boundingBox(), await dot(page).locator('i').boundingBox()];
  assert.deepEqual(
    sizes.map((b) => [b.width, b.height]),
    [
      [44, 44],
      [38, 38],
    ],
  );
  await dot(page).click();
  assert.equal(await checks(page).count(), 1);
  await page.keyboard.press('Escape');
  await nudge(page, 'Q2', -25);
  const red = await look();
  assert.deepEqual([red.text, red.animationName, red.animationDuration], ['1', 'problem-pulse', '1.5s']);
  assert.notEqual(red.backgroundColor, green.backgroundColor);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal((await look()).animationName, 'none');
  assert.deepEqual(errors, []);
  await context.close();
});

test('the road button writes the distances and paints the passages, with no label on another', async () => {
  for (const o of [PHONE, SMALL, TABLET]) {
    const { page, context, errors } = await openApp(browser, o);
    const floor = () =>
      page
        .locator('.plan .floor')
        .first()
        .evaluate((e) => getComputedStyle(e).fill);
    const before = await floor();
    await road(page).click();
    await settled(page);
    assert.equal(await road(page).getAttribute('aria-pressed'), 'true');
    const all = await written(page);
    assert.ok(all.length > 10, String(all.length));
    assert.deepEqual(
      all.filter((cm) => +cm > 90),
      [],
    );
    assert.deepEqual(await overlapping(page), []);
    await painted(page);
    assert.equal(await page.locator('.plan .passages').count(), 1);
    assert.notEqual(await floor(), before);
    // Not saved.
    assert.equal(JSON.stringify(await state(page)).includes('road'), false);
    await road(page).click();
    assert.equal(await road(page).getAttribute('aria-pressed'), 'false');
    assert.deepEqual(await written(page), []);
    assert.equal(await page.locator('.plan .passages').count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('a long evening name is shown as written, shortened, and the buttons stay on screen', async () => {
  const name = '<b>Cenone</b> di fine anno con tutta la famiglia allargata e amici';
  assert.ok(name.length >= 60);
  for (const o of [PHONE, SMALL, TABLET]) {
    const { page, context, errors } = await openApp(browser, { ...o, ...plan(NEAR, [], { name }) });
    const title = capsule(page).locator('b');
    assert.equal(await title.textContent(), name);
    assert.ok(await title.evaluate((e) => e.scrollWidth > e.clientWidth));
    const boxes = await page
      .locator('.top-row button, .dock button')
      .evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON()));
    for (const b of boxes) assert.ok(b.left >= 0 && b.right <= o.viewport.width && b.width > 20, JSON.stringify(b));
    const undo = await button(page, 'Annulla').boundingBox();
    const first = await capsule(page).boundingBox();
    assert.ok(first.x + first.width <= undo.x);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('from the options or a table, the capsule leads to Altro with the bottom bar working', async () => {
  for (const open of [
    (page) => button(page, 'Opzioni per disporre').click(),
    async (page) => (await fingers(page)).doubleTap(center(await table(page, 'Q1').locator('.top').boundingBox())),
  ]) {
    const { page, context, errors } = await openApp(browser, { ...PHONE, ...plan(NEAR) });
    await open(page);
    await settled(page);
    assert.equal(await page.getByRole('dialog').count(), 1);
    await capsule(page).click();
    await settled(page);
    assert.equal(await page.getByRole('tab', { name: 'Altro' }).getAttribute('aria-selected'), 'true');
    await page.getByRole('tab', { name: 'Pianta' }).click({ timeout: 5000 });
    assert.equal(await page.getByRole('tab', { name: 'Pianta' }).getAttribute('aria-selected'), 'true');
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

/** What the marks of the problem tables cover, and their size. */
const marks = (page) =>
  page.locator('.plan .alarm').evaluateAll((all) =>
    all.map((mark) => {
      const m = mark.querySelector('circle').getBoundingClientRect();
      const t = document.querySelector(`[data-table="${mark.dataset.of}"]`);
      const covered = [...t.querySelectorAll('text, .lock')].filter((e) => {
        const b = e.getBoundingClientRect();
        return b.width && m.left < b.right && m.right > b.left && m.top < b.bottom && m.bottom > b.top;
      });
      const after = [...document.querySelectorAll('.plan .table')].every(
        (e) => e.compareDocumentPosition(mark) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      return { of: mark.dataset.of, size: Math.round(m.width), covered: covered.length, after, text: mark.textContent };
    }),
  );

test('a table with a problem carries a mark that covers nothing of it, of one size at any zoom', async () => {
  const single = { k: 1, h: [0, 0], lock: 1 };
  const tables = [at(1600, 800, single), at(1690, 800, single), at(1600, 1100, { a: 0, rot: 1, k: 3, lock: 1 })];
  tables.push(at(1650, 1100, { k: 3, sh: 'L', a: 2 }));
  for (const o of [PHONE, TABLET]) {
    const { page, context, errors } = await openApp(browser, { ...o, ...plan(tables) });
    const check = async () => {
      const all = await marks(page);
      assert.equal(all.length, await page.locator('.plan .table.bad').count());
      assert.ok(all.length >= 2);
      for (const m of all) assert.deepEqual(m, { of: m.of, size: all[0].size, covered: 0, after: true, text: '!' });
      return all[0].size;
    };
    const size = await check();
    assert.ok(size >= 14 && size <= 17, String(size));
    await page.mouse.move(200, 400);
    await page.mouse.wheel(0, -300);
    await settled(page);
    assert.equal(await check(), size);
    await (await fingers(page)).doubleTap(center(await table(page, 'Q1').locator('.top').boundingBox()));
    await settled(page);
    assert.equal(await check(), size);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('two tables that touch have a red 0 between them', async () => {
  const single = { k: 1, h: [1, 1] };
  const { page, context, errors } = await openApp(browser, {
    ...TABLET,
    ...plan([at(1600, 800, single), at(1600 + 80 + 90, 800, single)]),
  });
  assert.match(await spoken(page), /solo 0 cm/);
  assert.deepEqual(await written(page), ['0']);
  assert.equal(await page.locator('.plan .distance.bad').count(), 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the image of the passages waits for Pianta, and the old one stays faded until then', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...plan(NEAR) });
  await road(page).click();
  const image = page.locator('.plan .passages');
  await image.waitFor({ state: 'attached' });
  const shown = await image.getAttribute('href');
  await page.getByRole('tab', { name: 'Altro' }).click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(1500);
  assert.equal(await image.getAttribute('href'), shown, 'not built while hidden');
  await page.evaluate(() => {
    const image = document.querySelector('.plan .passages');
    window.seen = [];
    const note = () => window.seen.push([image.classList.contains('stale'), image.getAttribute('href')]);
    new MutationObserver(note).observe(image, { attributes: true });
  });
  await page.getByRole('tab', { name: 'Pianta' }).click();
  await page.waitForFunction((old) => document.querySelector('.plan .passages').getAttribute('href') !== old, shown);
  await frame(page);
  assert.equal(await image.evaluate((e) => e.classList.contains('stale')), false);
  // A drop: first the old image, faded, then the new one.
  await page.evaluate(() => (window.seen = []));
  const before = await image.getAttribute('href');
  await nudge(page, 'Q2', -25);
  await page.waitForFunction((old) => document.querySelector('.plan .passages').getAttribute('href') !== old, before);
  assert.ok((await page.evaluate(() => window.seen)).some(([stale, href]) => stale && href === before));
  assert.deepEqual(errors, []);
  await context.close();
});

test('the capsule does nothing while a table is pressed or dragged', async () => {
  // Chromium gives no click to a second finger: a finger while the mouse drags does.
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...plan(NEAR) });
  await nudge(page, 'Q2', -25);
  const q1 = () => table(page, 'Q1').locator('.top').boundingBox();
  const touch = await fingers(page);
  const from = center(await q1());
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x - 40, from.y, { steps: 4 });
  await settled(page);
  const moved = await q1();
  await touch.tap(center(await capsule(page).boundingBox()));
  await touch.tap(center(await dot(page).boundingBox()));
  assert.equal(await checks(page).count(), 0);
  await settled(page);
  await page.mouse.move(from.x - 41, from.y);
  await settled(page);
  assert.ok(Math.abs((await q1()).x - moved.x) < 3, `${(await q1()).x} ${moved.x}`);
  assert.equal(await table(page, 'Q1').getAttribute('aria-pressed'), 'true');
  await page.mouse.up();
  assert.deepEqual(errors, []);
  await context.close();
});

/** The labels of the distances of the touched table that the screen, a control or the sheet hides. */
const hiddenLabels = (page) =>
  page.evaluate(() => {
    const covers = [...document.querySelectorAll('.top-row > *, .rooms:not(.away), .sheet.panel')];
    return [...document.querySelectorAll('.plan .distance.own, .plan .distance.bad')].flatMap((label) => {
      const b = label.querySelector('rect').getBoundingClientRect();
      const out = b.left < 0 || b.top < 0 || b.right > innerWidth || b.bottom > innerHeight;
      const under = covers.some((c) => {
        const o = c.getBoundingClientRect();
        return b.left < o.right && b.right > o.left && b.top < o.bottom && b.bottom > o.top;
      });
      return out || under ? [label.textContent] : [];
    });
  });

test('the distances of the touched table stay in sight above its sheet', async () => {
  for (const o of [PHONE, SMALL]) {
    for (const id of ['Q1', 'Q2', 'Q3', 'Q6', 'R2']) {
      const { page, context, errors } = await openApp(browser, o);
      if (id === 'R2') await button(page, 'Tutte').click();
      await settled(page);
      await (await fingers(page)).doubleTap(center(await table(page, id).locator('.top').boundingBox()));
      await settled(page);
      assert.ok((await page.locator('.plan .distance.own').count()) > 0);
      assert.deepEqual(await hiddenLabels(page), [], `${o.viewport.width} ${id}`);
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});

test('from the sheet of another table, the list of the dot brings the problem on screen and leaves it there', async () => {
  const tables = [...NEAR, at(700, 300)];
  for (const o of [PHONE, SMALL]) {
    const { page, context, errors } = await openApp(browser, { ...o, ...plan(tables) });
    await nudge(page, 'Q2', -25);
    await page
      .getByRole('group', { name: 'Sale' })
      .getByRole('button', { name: /^Saletta/ })
      .click();
    await settled(page);
    const other = await page.locator('[data-table]:not(.bad)').getAttribute('data-table');
    await (await fingers(page)).doubleTap(center(await table(page, other).locator('.top').boundingBox()));
    await settled(page);
    await dot(page).click();
    await settled(page);
    await checks(page)
      .getByRole('button', { name: /solo 20 cm/ })
      .click();
    await settled(page);
    await settled(page);
    assert.equal(await page.getByRole('dialog').count(), 0);
    await clear(page, ['Q1', 'Q2']);
    // It is the view the person has asked for: another sheet gives it back.
    const view = () => page.locator('.plan > g').getAttribute('style');
    const asked = await view();
    await (await fingers(page)).doubleTap(center(await table(page, 'Q1').locator('.top').boundingBox()));
    await settled(page);
    await button(page.getByRole('dialog'), 'Chiudi').click();
    await settled(page);
    assert.equal(await view(), asked);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('the note of a divided group follows its tables', async () => {
  const { page, context, errors } = await openApp(browser, { ...TABLET, ...plan([], [{ n: 'Rossi', p: 60 }], STOCK) });
  await arrange(page);
  const own = page.locator('[data-table][aria-label*="Rossi"]');
  const n = await own.count();
  assert.ok(n > 2, String(n));
  const note = async () => /diviso in (\d+) tavoli/.exec((await checks(page).textContent()) ?? '')?.[1];
  const remove = async () => {
    const id = await own.first().getAttribute('data-table');
    await table(page, id).focus();
    await page.keyboard.press('Enter');
    await table(page, id).focus();
    await page.keyboard.press('Delete');
    await settled(page);
  };
  await remove();
  await dot(page).click();
  assert.equal(await note(), String(n - 1));
  while ((await own.count()) > 1) await remove();
  assert.doesNotMatch(await spoken(page), /nota/);
  await button(page, 'Annulla').click();
  await settled(page);
  await dot(page).click();
  assert.equal(await note(), '2');
  assert.deepEqual(errors, []);
  await context.close();
});

/** Each of these replaces the list or the plan, so the note of before is not about it. */
test('the note of an arrangement is gone with another evening, list or layout', async () => {
  // The same group, small enough for the two tables it has in the saved evening.
  const tables = [at(1600, 800, { p: 1, pp: 4 }), at(1600, 1300, { p: 1, pp: 4 })];
  const res = groups([{ n: 'Rossi', p: 8 }]);
  const scen = { Domani: { tables, res, zones: [], savedAt: 1 } };
  const text = JSON.stringify([
    [1600, 800, 2, 0, 1, 1],
    [1600, 1300, 2, 0, 1, 1],
  ]);
  const go = (page, name) => page.getByRole('tab', { name, exact: true }).click();
  const ways = {
    evening: async (page) => {
      await go(page, 'Altro');
      await page.getByRole('button', { name: /^Serate salvate/ }).click();
      await page.getByRole('button', { name: /^Apri/ }).click();
      const yes = page.locator('dialog.confirm').getByRole('button', { name: 'Apri', exact: true });
      if (await yes.count()) await yes.click();
    },
    layout: async (page) => {
      await go(page, 'Altro');
      await page.getByRole('button', { name: /^Copia o carica/ }).click();
      await page.getByRole('textbox').fill(text);
      await button(page, 'Carica dal testo').click();
    },
    list: async (page) => {
      await go(page, 'Prenotazioni');
      await button(page, 'Altre azioni').click();
      await page.getByRole('menuitem', { name: 'Incolla prenotazioni' }).click();
      await page.getByRole('textbox').fill('Rossi;20:30;40');
      await button(page, 'Carica dal testo').click();
      await page.locator('dialog.confirm').getByRole('button', { name: 'Sostituisci', exact: true }).click();
    },
  };
  for (const [what, way] of Object.entries(ways)) {
    const { page, context, errors } = await openApp(browser, { ...TABLET, ...plan([], LARGE, { scen, ...STOCK }) });
    await arrange(page);
    assert.match(await spoken(page), /nota/);
    await way(page);
    await go(page, 'Pianta');
    await settled(page);
    assert.doesNotMatch(await spoken(page), /nota/, what);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

/** The name, the dot and the buttons beside it keep apart, and on screen. */
test('the print button fits beside "Annulla" with a long name and the dot', async () => {
  const name = 'Cenone di fine anno con tutta la famiglia allargata e gli amici';
  assert.ok(name.length >= 60);
  for (const o of [SMALL, PHONE, NARROW, TABLET]) {
    const where = `${o.viewport.width}`;
    const { page, context, errors } = await openApp(browser, { ...o, ...plan(NEAR, [], { name }) });
    const first = await capsule(page).boundingBox();
    const mark = await dot(page).boundingBox();
    const undo = await button(page, 'Annulla').boundingBox();
    const print = await button(page, 'Stampa').boundingBox();
    assert.ok(first.x + first.width <= mark.x && mark.x + mark.width <= undo.x, where);
    assert.ok(undo.x + undo.width <= print.x, where);
    assert.ok(print.x + print.width <= o.viewport.width, where);
    for (const b of [undo, print]) assert.ok(b.width >= 44 && b.height >= 44, `${where}: ${JSON.stringify(b)}`);
    // Nothing lies over it.
    const on = await button(page, 'Stampa').evaluate((e) => {
      const r = e.getBoundingClientRect();
      return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
    assert.ok(on, where);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

/** The marks that a number of a distance touches, or nearly. */
const touching = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.plan .alarm')].flatMap((mark) => {
      const m = mark.querySelector('circle').getBoundingClientRect();
      return [...document.querySelectorAll('.plan .distance rect, .plan .distance.plain text')]
        .filter((e) => {
          const b = e.getBoundingClientRect();
          const gap = 1;
          return m.left < b.right + gap && m.right > b.left - gap && m.top < b.bottom + gap && m.bottom > b.top - gap;
        })
        .map((e) => `${mark.dataset.of} ${e.parentNode.textContent}`);
    }),
  );

test('the mark of a problem and a number do not touch', async () => {
  for (const o of [SMALL, NARROW, PHONE]) {
    const { page, context, errors } = await openApp(browser, o);
    await nudge(page, 'Q2', 25);
    assert.ok((await page.locator('.plan .alarm').count()) >= 2);
    assert.deepEqual(await touching(page), [], `${o.viewport.width}`);
    await road(page).click();
    await settled(page);
    assert.deepEqual(await touching(page), [], `${o.viewport.width} road`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('opening "Controlli" leaves the add and zone modes, and a tap on the empty plan closes it', async () => {
  // Two passages too narrow: the dot opens the list.
  const tables = [800, 1300].flatMap((y) => [at(1600, y), at(1600 + 160 + 90 + 20, y)]);
  for (const name of ['Aggiungi tavolo', 'Zona libera']) {
    const { page, context, errors } = await openApp(browser, { ...PHONE, ...plan(tables) });
    await button(page, name).click();
    assert.equal(await button(page, name).getAttribute('aria-pressed'), 'true');
    await dot(page).click();
    await settled(page);
    assert.equal(await checks(page).count(), 1);
    assert.equal(await button(page, name).getAttribute('aria-pressed'), 'false');
    const fingertip = await fingers(page);
    await fingertip.tap({ x: 30, y: 200 });
    await settled(page);
    assert.equal(await checks(page).count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
  }
});
