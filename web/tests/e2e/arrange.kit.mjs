// What the tests of arranging share.
import assert from 'node:assert/strict';
import { after, before } from 'node:test';
import browserHelpers from '../browser.cjs';

const { APP, idle, launch, openApp } = browserHelpers;

/** The browser of the test file that asks for it, closed after its tests. */
export let browser;
export function useBrowser() {
  before(async () => {
    browser = await launch();
  });
  after(async () => {
    await browser.close();
  });
}

export const PHONE = { viewport: { width: 412, height: 892 }, device: { hasTouch: true, isMobile: true } };

export const TABLET = { viewport: { width: 1280, height: 800 }, device: { hasTouch: true, isMobile: true } };

export const saved = (state) => ({ init: [(s) => localStorage.setItem('simSale2', s), JSON.stringify(state)] });

export const empty = saved({ tables: [], res: [] });

export const button = (scope, name) => scope.getByRole('button', { name, exact: true });

export const main = (page) => page.locator('.dock .split button').first();

export const arrow = (page) => button(page, 'Opzioni per disporre');

export const options = (page, tablet) => page.getByRole(tablet ? 'region' : 'dialog', { name: 'Come disporli' });

export const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));

export const busy = (page) => page.evaluate(() => document.documentElement.hasAttribute('data-busy'));

export const tables = (page) => page.locator('[data-table]').count();

/** The sample groups already in their places, with nothing to undo; p changes the rules. */
export async function arranged(p) {
  const { page, context } = await openApp(browser, PHONE);
  const sample = await state(page);
  await context.close();
  return saved({ ...sample, p: { ...sample.p, ...p }, sim: { ...sample.sim, stock: 70 } });
}

/** The same with no table on the plan yet. */
export async function unseated() {
  const [, state] = (await arranged()).init;
  return saved({ ...JSON.parse(state), tables: [] });
}

export const FESTA = 'Festa 4 file da 20';

/** The question before the tables on the plan are replaced. */
export const question = (page) => page.getByRole('dialog', { name: 'Sostituire la pianta?' });

/** Waits until the answer to a question has been acted on: closed, it is still in the page for a moment. */
export const answered = (page) => page.locator('dialog.confirm').waitFor({ state: 'detached' });

export async function replace(page) {
  await button(question(page), 'Sostituisci').click();
  await answered(page);
}

/** Presses one of the options of the phone sheet, with yes to its question, and waits for it. */
export async function choose(page, name) {
  await arrow(page).click();
  await button(options(page), name).click();
  if ([FESTA, 'Capienza massima'].includes(name)) await replace(page);
  await idle(page);
}

export const rules = ({ party, frow, fside }) => ({ party, frow, fside });

/** The hot reload hook hands out the live state; text is a state to start from. */
export const HOOK = (text) => {
  if (text) localStorage.setItem('simSale2', text);
  window.claude = { hot: { snapshot: (read) => (window.live = read) } };
};

export const ZONE = [2000, 1300, 200, 150];

export const bare = (more) => saved({ tables: [], res: [], ...more });

export const zones = async (page) => (await state(page)).zones;

/** Waits for the frame and the render after a gesture. */
export const frame = (page) =>
  page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 1))));

/** Screen point of a point of the plan. */
export const screenOf = (page, x, y) =>
  page.locator('svg.plan > g').evaluate(
    (g, [x, y]) => {
      const p = new DOMPoint(x, y).matrixTransform(g.getScreenCTM());
      return { x: p.x, y: p.y };
    },
    [x, y],
  );

export const pressed = (page) =>
  Promise.all(['Aggiungi tavolo', 'Zona libera'].map((n) => button(page, n).getAttribute('aria-pressed')));

/** A first opening closed while the tables are being placed: the next load is free to end it. */
export async function cutShort() {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // The arrangement waits on short timers: here they never come.
  await page.addInitScript(() => {
    const real = window.setTimeout;
    // The session storage may reach a reloaded page late on a slow computer.
    const again = performance.getEntriesByType('navigation')[0]?.type === 'reload';
    if (!again) window.setTimeout = (fn, ms, ...a) => (ms ? real(fn, ms, ...a) : 0);
  });
  await page.goto('file://' + APP);
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-busy'));
  assert.equal((await state(page)).tables.length, 0);
  return { page, context, errors };
}
