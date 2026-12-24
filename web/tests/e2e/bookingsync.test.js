// The section on its own, to change its data as another device would.
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import browserHelpers from '../browser.cjs';

const { launch } = browserHelpers;

const harness = `
import { render } from 'preact';
import { BookingsSection } from './sections/bookings/BookingsSection.jsx';
import { ctx, rev } from './context.js';
import { busy } from './view.js';
const booking = (id, n) => ({ id, n, t: '20:30', p: 2, d: 120, r: '', sh: 'A' });
ctx.S = { res: [booking(1, 'Verdi'), booking(2, 'Bassi')], tables: [], sim: {}, gen: { n: 1, mode: 'turni', m: [1, 0, 0, 0], seed: 1 } };
ctx.A = { g: [] };
ctx.SIM = { open: 1155, out: [] };
const redraw = () => rev.value++;
ctx.refresh = () => {
  window.calculations = (window.calculations ?? 0) + 1;
  redraw();
};
window.leave = () => render(null, document.body);
window.res = () => ctx.S.res;
window.busy = (on) => (busy.value = on ? { progress: null } : null);
window.change = (id, key, value) => { ctx.S.res.find((r) => r.id === id)[key] = value; redraw(); };
window.drop = (id) => { ctx.S.res = ctx.S.res.filter((r) => r.id !== id); redraw(); };
render(<BookingsSection />, document.body);
`;

let browser;
let script;
before(async () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const out = await build({
    stdin: { contents: harness, resolveDir: path.join(here, '../../src/ui'), loader: 'jsx' },
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    loader: { '.svg': 'text' },
  });
  script = out.outputFiles[0].text;
  browser = await launch();
});
after(async () => {
  await browser.close();
});

async function open() {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setContent('<!doctype html><body></body>');
  await page.addScriptTag({ content: script });
  const done = async () => {
    assert.deepEqual(errors, []);
    await context.close();
  };
  return { page, done };
}
const settle = (page) => page.evaluate(() => new Promise((done) => setTimeout(done, 100)));
const row = (page, name) => page.getByRole('listitem').getByRole('button').filter({ hasText: name });
const field = (page, label) => page.getByRole('dialog').getByLabel(label, { exact: true });

test('leaving an untouched field keeps the change of a colleague', async () => {
  const { page, done } = await open();
  await row(page, 'Verdi').click();
  for (const [label, key, value] of [
    ['Nome', 'n', 'Gialli'],
    ['Ora di arrivo', 't', '21:15'],
  ]) {
    await field(page, label).focus();
    await page.evaluate(([k, v]) => window.change(1, k, v), [key, value]);
    await settle(page);
    await field(page, label).blur();
    await settle(page);
    assert.equal(await page.evaluate((k) => window.res()[0][k], key), value, label);
    assert.equal(await field(page, label).inputValue(), value, label);
  }
  // What the person writes is saved, once.
  await field(page, 'Nome').fill('  Neri  ');
  await field(page, 'Nome').blur();
  await settle(page);
  assert.equal(await page.evaluate(() => window.res()[0].n), 'Neri');
  assert.equal(await field(page, 'Nome').inputValue(), 'Neri');
  await field(page, 'Nome').focus();
  await page.evaluate(() => window.change(1, 'n', 'Rosa'));
  await field(page, 'Nome').blur();
  assert.equal(await page.evaluate(() => window.res()[0].n), 'Rosa');
  await done();
});

test('the paste page keeps its text when the group under it is deleted elsewhere', async () => {
  const { page, done } = await open();
  await row(page, 'Verdi').click();
  await page.getByRole('button', { name: 'Altre azioni' }).click();
  await page.getByRole('menuitem', { name: 'Incolla prenotazioni' }).click();
  const text = page.locator('textarea');
  await text.fill('Rosa;20:00;3');
  await page.evaluate(() => window.drop(1));
  await settle(page);
  assert.equal(await text.inputValue(), 'Rosa;20:00;3');
  await page.getByRole('button', { name: 'Indietro' }).click();
  await settle(page);
  assert.equal(await page.getByRole('dialog').count(), 0);
  await done();
});

test('a calculation still waiting is done when the page or the section is left', async () => {
  const { page, done } = await open();
  await row(page, 'Verdi').click();
  const leaving = {
    pagehide: () => dispatchEvent(new Event('pagehide')),
    hidden: () => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    },
    section: () => window.leave(),
  };
  for (const [name, leave] of Object.entries(leaving)) {
    await settle(page);
    await page.waitForTimeout(300);
    const before = await page.evaluate(() => window.calculations ?? 0);
    const more = page.getByRole('button', { name: 'Una persona in più' });
    const waiting = await more.evaluate((e) => {
      e.click();
      return new Promise((done) =>
        setTimeout(() => {
          e.click();
          done(window.calculations);
        }, 20),
      );
    });
    assert.equal(waiting, before + 1, name);
    await page.evaluate(leave);
    assert.equal(await page.evaluate(() => window.calculations), before + 2, name);
  }
  await done();
});

test('a text does not load while the tables are being arranged', async () => {
  const { page, done } = await open();
  await page.getByRole('button', { name: 'Altre azioni', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Incolla prenotazioni' }).click();
  const load = page.getByRole('button', { name: 'Carica dal testo' });
  await page.evaluate(() => window.busy(true));
  await settle(page);
  assert.ok(await load.isDisabled());
  await page.evaluate(() => window.busy(false));
  await settle(page);
  assert.ok(await load.isEnabled());
  await done();
});
