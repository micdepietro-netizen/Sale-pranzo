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

const l = { x: 1600, y: 800, sh: 'L', k: 3, a: 2, h: [1, 1], p: 1, manual: 1, sides: [7, 0, null, null, null, null] };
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
  const init = [saved.init, () => (window.print = () => {})];
  const { page, context, errors } = await openApp(browser, { init });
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
  await panel.getByRole('button', { name: 'A U', exact: true }).click();
  const after = await first(page);
  assert.deepEqual([after.sh, after.manual, after.sides], ['U', undefined, undefined]);
  await page.getByRole('button', { name: 'Annulla' }).click();
  assert.deepEqual([(await first(page)).manual, (await first(page)).sides], [1, l.sides]);
  assert.deepEqual(errors, []);
  await context.close();
});
