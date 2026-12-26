// Arranging from Prenotazioni, and what stays open from one section to another.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { idle, launch, openApp } = browserHelpers;

const screen = (width, height) => ({ viewport: { width, height }, device: { hasTouch: true, isMobile: true } });
const PHONE = screen(412, 892);
const TABLET = screen(1280, 800);

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const booking = (id, n, o) => ({ id, n, t: '20:30', p: 4, d: 120, r: '', sh: 'A', ...o });
const two = () => ({
  tables: [{ id: 'T1', x: 1600, y: 800, k: 2, h: [1, 1], p: null }],
  res: [booking(1, 'Verdi'), booking(2, '')],
  nid: 3,
  // "Disponi i tavoli" needs the number of tables.
  sim: { stock: 30 },
});

async function open(size, tab = 'Prenotazioni', state = two()) {
  const app = await openApp(browser, {
    ...size,
    web: true,
    init: [(s) => localStorage.getItem('simSale2') ?? localStorage.setItem('simSale2', s), JSON.stringify(state)],
  });
  await go(app.page, tab);
  return app;
}
const finish = async ({ context, errors }) => {
  assert.deepEqual(errors, []);
  await context.close();
};
const go = (page, name) => page.getByRole('tab', { name, exact: true }).click();
const current = (page) => page.getByRole('tab', { selected: true }).innerText();
const section = (page) => page.getByRole('tabpanel', { name: 'Prenotazioni' });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const arrow = (page) => button(section(page), 'Opzioni per disporre');
const options = (page) => section(page).locator('[aria-label="Come disporli"]');
const row = (page, name) => section(page).getByRole('listitem').getByRole('button').filter({ hasText: name });
const arrivals = (page) => section(page).getByRole('heading', { name: 'Arrivi' });
const back = (page) => page.evaluate(() => window.appBack());
const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
/** Nothing is open: back has nowhere to go from Live, where it leads. */
const nothingLeft = async (page) => {
  assert.equal(await current(page), 'Live');
  assert.equal(await back(page), false);
};
/** Nothing is open on Pianta: back only goes to Live. */
const nothingOpen = async (page) => {
  assert.equal(await current(page), 'Pianta');
  assert.equal(await back(page), true);
  await nothingLeft(page);
};

test('the arrow opens the options, on a phone as a sheet and on a tablet beside the list', async () => {
  for (const size of [PHONE, TABLET]) {
    const app = await open(size);
    const { page } = app;
    await arrow(page).click();
    await options(page).waitFor();
    assert.equal(await options(page).getAttribute('role'), 'dialog');
    assert.equal(await arrivals(page).count(), 0);
    // A tablet keeps the button at the top in sight, so the panel has none.
    assert.equal(await button(options(page), 'Disponi i tavoli').count(), size === TABLET ? 0 : 1);
    await button(options(page), 'Chiudi').click();
    assert.equal(await options(page).count(), 0);
    if (size === TABLET) await arrivals(page).waitFor();
    await arrow(page).click();
    assert.equal(await back(page), true);
    assert.equal(await options(page).count(), 0);
    assert.equal(await current(page), 'Prenotazioni');
    await finish(app);
  }
});

test('on a tablet the options take the place of the open group, which comes back', async () => {
  const app = await open(TABLET);
  const { page } = app;
  await row(page, 'Verdi').click();
  await arrow(page).click();
  await options(page).waitFor();
  assert.equal(await section(page).getByRole('dialog').count(), 1);
  await button(options(page), 'Chiudi').click();
  await section(page).getByRole('dialog', { name: 'Verdi' }).waitFor();
  await finish(app);
});

test('every button that calculates goes to Pianta, from the button and from the options', async () => {
  for (const size of [PHONE, TABLET]) {
    for (const name of [null, 'Disponi i tavoli', 'Capienza massima', 'Festa 4 file da 20', 'Svuota la pianta']) {
      // The options of a tablet have no such button.
      if (size === TABLET && name === 'Disponi i tavoli') continue;
      const app = await open(size);
      const { page } = app;
      if (name) {
        await arrow(page).click();
        await button(options(page), name).click();
      } else await button(section(page), 'Disponi i tavoli').click();
      if (name === 'Svuota la pianta') await button(page.locator('dialog.confirm'), 'Svuota').click();
      if (/^(Capienza|Festa)/.test(name)) await button(page.locator('dialog.confirm'), 'Sostituisci').click();
      await page.getByRole('tab', { name: 'Pianta', selected: true }).waitFor({ timeout: 120000 });
      await idle(page);
      const { length } = (await state(page)).tables;
      if (name === 'Svuota la pianta') assert.equal(length, 0);
      else assert.ok(length > 1, name);
      // The options of a tablet are part of its Pianta; a phone has no sheet left.
      await nothingOpen(page);
      await finish(app);
    }
  }
});

test('"Svuota", "Capienza massima" and "Festa" answered no leave the person where they were', async () => {
  const app = await open(PHONE);
  const { page } = app;
  await arrow(page).click();
  for (const name of ['Svuota la pianta', 'Capienza massima', 'Festa 4 file da 20']) {
    await button(options(page), name).click();
    await button(page.locator('dialog.confirm'), 'Annulla').click();
    assert.equal(await current(page), 'Prenotazioni', name);
    assert.equal(await options(page).count(), 1, name);
  }
  await finish(app);
});

// A menu or a text page covers the bar: there is no leaving a section with one.
test('nothing open in one section follows to another, on a tablet', async () => {
  const opened = {
    'a table': ['Pianta', (page) => page.locator('[data-table]').first().press('Enter')],
    'a group': ['Prenotazioni', (page) => row(page, 'Verdi').click()],
    'the options': ['Prenotazioni', (page) => arrow(page).click()],
  };
  for (const [what, [from, act]] of Object.entries(opened)) {
    for (const to of ['Pianta', 'Prenotazioni', 'Serata', 'Altro']) {
      if (to === from) continue;
      const app = await open(TABLET, from);
      const { page } = app;
      await act(page);
      await go(page, to);
      if (to !== 'Pianta') {
        assert.equal(await back(page), true, `${what}, ${to}`);
        assert.equal(await current(page), 'Live', `${what}, ${to}`);
        await go(page, 'Pianta');
      }
      assert.equal(await current(page), 'Pianta', `${what}, ${to}`);
      // The plan keeps the touched table: its panel is back with it, in sight.
      if (what === 'a table') {
        assert.equal(await page.getByRole('dialog').isVisible(), true, `${what}, ${to}`);
        assert.equal(await back(page), true, `${what}, ${to}`);
        assert.equal(await page.getByRole('dialog').count(), 0, `${what}, ${to}`);
      }
      await nothingOpen(page);
      await finish(app);
    }
  }
});

test('on a phone back closes the sheet of each section, then goes to Live, with nothing left', async () => {
  for (const act of [(page) => row(page, 'Verdi').click(), (page) => arrow(page).click()]) {
    const app = await open(PHONE);
    const { page } = app;
    await act(page);
    await section(page).getByRole('dialog').waitFor();
    assert.equal(await back(page), true);
    assert.equal(await current(page), 'Prenotazioni');
    assert.equal(await back(page), true);
    await nothingLeft(page);
    await finish(app);
  }
  for (const tab of ['Serata', 'Altro']) {
    const app = await open(PHONE, tab);
    assert.equal(await back(app.page), true);
    await nothingLeft(app.page);
    await finish(app);
  }
});

test('a group with no name reads "Senza nome" in gray', async () => {
  const app = await open(PHONE);
  const { page } = app;
  const name = row(page, 'Senza nome').locator('b');
  assert.equal(await name.textContent(), 'Senza nome');
  const color = (locator) => locator.evaluate((e) => getComputedStyle(e).color);
  const gray = await color(row(page, 'Verdi').locator('small'));
  assert.equal(await color(name), gray);
  assert.notEqual(await color(row(page, 'Verdi').locator('b')), gray);
  await finish(app);
});

test('the buttons at the top of Prenotazioni are whole on every width', async () => {
  for (const size of [screen(360, 740), PHONE, screen(1000, 700), TABLET]) {
    const app = await open(size);
    const cut = await section(app.page).evaluate((root) => {
      const main = root.querySelector('.bookings-main').getBoundingClientRect();
      return [...root.querySelectorAll('.bookings-head button, .bookings-actions button')]
        .filter((b) => {
          const r = b.getBoundingClientRect();
          return (
            r.left < main.left - 0.5 ||
            r.right > Math.min(main.right, innerWidth) + 0.5 ||
            b.scrollWidth > b.clientWidth
          );
        })
        .map((b) => b.getAttribute('aria-label') || b.textContent);
    });
    assert.deepEqual(cut, [], `${size.viewport.width}`);
    // The buttons do not take so much that the title breaks.
    const lines = await section(app.page)
      .getByRole('heading', { level: 1 })
      .evaluate((h) => Math.round(h.offsetHeight / parseFloat(getComputedStyle(h).lineHeight)));
    assert.equal(lines, 1, `${size.viewport.width}`);
    await finish(app);
  }
});
