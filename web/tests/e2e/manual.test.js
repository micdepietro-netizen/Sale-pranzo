// Seats chosen by hand: what the plan and the paper draw, and what forgets them.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { launch, openApp } = browserHelpers;
const PHONE = { viewport: { width: 412, height: 892 }, device: { hasTouch: true, isMobile: true } };

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const l = {
  x: 1600,
  y: 800,
  sh: 'L',
  k: 3,
  a: 2,
  h: [1, 1],
  p: 1,
  manual: 1,
  sides: [7, 0, null, null, null, null],
  of: 1,
};
const res = [{ id: 1, n: 'Rossi', t: '20:30', d: 120, r: '', p: 4 }];
const saved = {
  init: [
    (s) => !localStorage.getItem('simSale2') && localStorage.setItem('simSale2', s),
    JSON.stringify({ tables: [l], res }),
  ],
};
const first = async (page) => (await page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')))).tables[0];
const widths = (scope) => scope.locator('.chair').evaluateAll((all) => all.map((e) => +e.getAttribute('width')));

test('the plan and the print draw the chosen seats, narrower where they are close', async () => {
  const { page, context, errors } = await openApp(browser, saved);
  await page.evaluate(() => (window.print = () => {}));
  const chosen = 240 / 7;
  for (const scope of [page.locator('svg.plan [data-table]'), page.locator('#printView .table')]) {
    if (!(await scope.count())) await page.getByRole('button', { name: 'Stampa' }).click();
    const all = await widths(scope);
    // Seven on the top side, none on the right one; the others as a normal L.
    assert.equal(all.filter((w) => w === chosen * 0.75).length, 7);
    assert.equal(all.length, 7 + 1 + 2 + 1 + 1);
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('a longer arm keeps the numbers, another shape forgets them', async () => {
  const { page, context, errors } = await openApp(browser, { ...PHONE, ...saved });
  await page.locator('[data-table]').focus();
  await page.keyboard.press('Enter');
  const panel = page.getByRole('dialog');
  await panel.getByRole('button', { name: 'Aggiungi un modulo' }).last().click();
  assert.deepEqual([(await first(page)).a, (await first(page)).sides], [3, l.sides]);
  await panel.getByRole('radio', { name: 'A U', exact: true }).click();
  const after = await first(page);
  assert.deepEqual([after.sh, after.manual, after.sides], ['U', undefined, undefined]);
  await page.getByRole('button', { name: 'Annulla' }).click();
  assert.deepEqual([(await first(page)).manual, (await first(page)).sides], [1, l.sides]);
  assert.deepEqual(errors, []);
  await context.close();
});

test('who changes table: the group that stays keeps its chosen seats', async () => {
  const tight = { id: 'a', x: 1540, y: 900, k: 9, h: [1, 1], p: 1, e: 1290, lock: true };
  const later = { id: 'b', x: 1540, y: 900, k: 9, h: [1, 1], p: 2, s: 1290 };
  const booking = (id, n, t, p, d) => ({ id, n, t, p, d, r: '', sh: 'A' });
  const state = {
    tables: [{ ...tight, manual: 1, sides: [11, 11, 0, 0], of: 1 }, later],
    res: [booking(1, 'Rossi', '19:30', 22, 120), booking(2, 'Bianchi', '21:30', 4, 60)],
    sim: { stock: 12, maxMoves: 0 },
  };
  const init = [(s) => !localStorage.getItem('simSale2') && localStorage.setItem('simSale2', s), JSON.stringify(state)];
  const { page, context, errors } = await openApp(browser, { ...PHONE, init });
  await page.getByRole('tab', { name: 'Prenotazioni', exact: true }).click();
  await page.getByRole('tabpanel').getByText('Rossi', { exact: true }).click();
  const panel = page.getByRole('dialog');
  await panel.getByRole('button', { name: 'Una persona in meno', exact: true }).click();
  await panel.getByRole('button', { name: 'Vedi chi cambia tavolo', exact: true }).click();
  await panel.getByRole('button', { name: 'Cambia tavolo', exact: true }).click();
  await page.waitForFunction(() =>
    JSON.parse(localStorage.getItem('simSale2')).tables.some((t) => t.p === 2 && t.x !== 1540),
  );
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')).tables);
  const mine = saved.filter((t) => t.p === 1);
  assert.deepEqual(
    mine.map((t) => [t.x, t.manual, t.sides, t.of]),
    [[1540, 1, [11, 11, 0, 0], 1]],
  );
  assert.deepEqual(
    saved.filter((t) => t.p !== 1 && t.sides),
    [],
  );
  assert.deepEqual(errors, []);
  await context.close();
});
