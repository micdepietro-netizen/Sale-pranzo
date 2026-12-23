// The checks: distances on the plan, the capsule, the list of problems, the road.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { fingers, launch, openApp } = browserHelpers;

const PHONE = { viewport: { width: 412, height: 892 }, device: { hasTouch: true, isMobile: true } };
const SMALL = { viewport: { width: 360, height: 740 }, device: { hasTouch: true, isMobile: true } };
const TABLET = { viewport: { width: 1280, height: 800 }, device: { hasTouch: true, isMobile: true } };

let browser;
before(async () => {
  browser = await launch();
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
const road = (page) => button(page, 'Mostra passaggi e distanze');
const distances = (page) => page.getByRole('group', { name: 'Distanze' }).locator('text');
const written = (page) => distances(page).allTextContents();
const checks = (page) => page.locator('[aria-label="Controlli"]');
const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
const frame = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 30))));
const settled = async (page) => {
  await frame(page);
  await page.waitForFunction(() => document.getAnimations().length === 0);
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
    assert.match(await capsule(page).innerText(), /Passaggi rispettati/);
    assert.equal(await road(page).getAttribute('aria-pressed'), 'false');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('a passage too narrow is written, marks both tables and names them in the capsule', async () => {
  for (const o of [PHONE, SMALL, TABLET]) {
    const { page, context, errors } = await openApp(browser, { ...o, ...plan(NEAR) });
    assert.match(await capsule(page).innerText(), /Passaggi rispettati/);
    await nudge(page, 'Q2', -25);
    assert.deepEqual(await written(page), ['20']);
    assert.match(await capsule(page).innerText(), /Q1 e Q2: solo 20 cm/);
    for (const id of ['Q1', 'Q2']) {
      assert.match(await table(page, id).getAttribute('aria-label'), /problema: solo 20 cm/);
      assert.match(await table(page, id).getAttribute('class'), /\bbad\b/);
    }
    // Away from the two tables, then the capsule brings them back.
    await page.mouse.move(200, 400);
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -200);
    await settled(page);
    await capsule(page).click();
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
  await settled(page);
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
  assert.match(await capsule(page).innerText(), /solo \d+ cm/);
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
    assert.match(await capsule(page).innerText(), /[2-9] problemi/);
    await capsule(page).click();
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
  const tables = [at(1600, 800, { p: 1, pp: 6 }), at(1600, 1300, { p: 1, pp: 6 })];
  const res = [
    { n: 'Rossi', p: 12 },
    { n: 'Verdi', p: 3 },
    { n: 'Neri', p: 70 },
  ];
  const { page, context, errors } = await openApp(browser, { ...TABLET, ...plan(tables, res) });
  await capsule(page).click();
  assert.match(await checks(page).textContent(), /Senza tavolo assegnato: Verdi, Neri/);
  await page.getByRole('tab', { name: 'Serata' }).click();
  await page.getByRole('tab', { name: 'Pianta' }).click();
  assert.equal(await checks(page).count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('with no problem the capsule opens the saved evenings', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...plan(NEAR) });
  await capsule(page).click();
  assert.equal(await page.getByRole('tab', { name: 'Altro' }).getAttribute('aria-selected'), 'true');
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
