// The shell of the app: the five sections, the bottom bar, the section it opens on,
// the theme, the embedded font, the back button and the upright tablet message.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { launch, openApp } = browserHelpers;

const NAMES = ['Live', 'Pianta', 'Prenotazioni', 'Serata', 'Altro'];
const SIZES = [
  { width: 412, height: 892 },
  { width: 1280, height: 800 },
  { width: 400, height: 640 },
];

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const tab = (page, name) => page.getByRole('tab', { name, exact: true });
const panelOf = (page, name) => page.getByRole('tabpanel', { name, exact: true });
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
const background = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

async function assertOpen(page, open) {
  for (const name of NAMES) {
    assert.equal(await tab(page, name).getAttribute('aria-selected'), String(name === open), `tab ${name}`);
    assert.equal(await panelOf(page, name).isVisible(), name === open, `section ${name}`);
  }
}

for (const viewport of SIZES) {
  test(`five sections that never scroll the page, at ${viewport.width} x ${viewport.height}`, async () => {
    const { page, context, errors } = await openApp(browser, { viewport });
    assert.equal(await page.getByRole('tab').count(), 5);
    await assertOpen(page, 'Pianta');
    for (const name of NAMES) {
      await tab(page, name).click();
      await assertOpen(page, name);
      assert.ok(await page.evaluate(() => document.scrollingElement.scrollHeight <= window.innerHeight), name);
      const box = await tab(page, name).boundingBox();
      assert.ok(box.width >= 44 && box.height >= 44, `${name} is large enough to touch`);
      assert.ok(box.x >= 0 && box.x + box.width <= viewport.width, `${name} is on screen`);
    }
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('after a reload the app is on Live, and the section left is still saved for older versions', async () => {
  const { page, context, errors } = await openApp(browser, { live: true });
  await tab(page, 'Prenotazioni').click();
  const { section, tab: old } = await saved(page);
  assert.deepEqual([section, old], ['bookings', 'layout']);
  await page.reload();
  await assertOpen(page, 'Live');
  assert.deepEqual(errors, []);
  await context.close();
});

test("a state of today's page opens on Live, with every table and the evening 31/12", async () => {
  const old = { ver: 6, p: {}, tables: [{ id: 'a', x: 700, y: 700, k: 2 }], res: [], tab: 'sim' };
  const { page, context, errors } = await openApp(browser, {
    live: true,
    init: [(s) => localStorage.getItem('simSale2') ?? localStorage.setItem('simSale2', s), JSON.stringify(old)],
  });
  await assertOpen(page, 'Live');
  const now = await saved(page);
  assert.equal(now.tables.length, 1);
  assert.equal(now.name, '31/12');
  await tab(page, 'Pianta').click();
  assert.ok(await panelOf(page, 'Pianta').getByText('31/12').isVisible());
  assert.deepEqual(errors, []);
  await context.close();
});

test('the ground follows the light or dark theme', async () => {
  for (const [colorScheme, ground] of [
    ['light', 'rgb(223, 229, 230)'],
    ['dark', 'rgb(20, 25, 27)'],
  ]) {
    const { page, context } = await openApp(browser, { device: { colorScheme } });
    assert.equal(await background(page), ground, colorScheme);
    await context.close();
  }
});

test('the theme chosen by the host wins over the device one', async () => {
  const { page, context } = await openApp(browser, { device: { colorScheme: 'light' } });
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
  assert.equal(await background(page), 'rgb(20, 25, 27)');
  await context.close();
});

test('the chosen one of every strip has one look, on a phone and on a tablet', async () => {
  const table = { id: 'a', x: 1600, y: 800, k: 2, h: [0, 0], p: 1 };
  const group = { id: 1, n: 'Rossi', p: 4, t: '20:30', d: 120, r: '' };
  for (const colorScheme of ['light', 'dark']) {
    for (const viewport of SIZES.slice(0, 2)) {
      const { page, context, errors } = await openApp(browser, {
        viewport,
        device: { colorScheme },
        init: [(s) => localStorage.setItem('simSale2', s), JSON.stringify({ tables: [table], res: [group] })],
      });
      const phone = viewport.width < 900;
      const strip = (name) => page.getByRole('radiogroup', { name, exact: true });
      /** The gray under the strip, then the look of the chosen one. */
      const look = (group) =>
        group.evaluate((e) => {
          const on = getComputedStyle(e.querySelector('[aria-checked="true"], [aria-pressed="true"]'));
          const { backgroundColor, backgroundImage } = getComputedStyle(e);
          // The rooms have their gray over the glass.
          const ground = /rgba?\([^)]*\)/.exec(backgroundImage)?.[0] ?? backgroundColor;
          return [ground, on.backgroundColor, on.color, on.boxShadow];
        });
      const looks = {};
      if (phone) {
        await page.getByRole('button', { name: 'Tutte', exact: true }).click();
        looks.rooms = await look(page.getByRole('group', { name: 'Sale', exact: true }));
        await page.getByRole('button', { name: 'Opzioni per disporre' }).click();
      }
      const heads = await look(strip('Capotavola'));
      if (phone) await page.keyboard.press('Escape');
      await page.locator('[data-table]').focus();
      await page.keyboard.press('Enter');
      looks.shape = await look(strip('Forma'));
      await page.keyboard.press('Escape');
      await tab(page, 'Serata').click();
      looks.views = await look(strip('Vista'));
      // Black on the dark theme too.
      assert.equal(heads[2], 'rgb(21, 24, 26)');
      assert.notEqual(heads[0], heads[1]);
      for (const [name, found] of Object.entries(looks))
        assert.deepEqual(found, heads, `${name}, ${colorScheme}, ${viewport.width}`);
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});

/** Where the words of an empty screen are, its look, and the free room around them. */
const emptyLook = (section, above, below) =>
  section.locator('.empty').evaluate(
    (box, [above, below]) => {
      const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
      const title = box.querySelector('.empty-title');
      const first = title.getBoundingClientRect();
      const last = box.lastElementChild.getBoundingClientRect();
      const { fontSize, fontWeight, letterSpacing, color, textAlign } = getComputedStyle(title);
      const { backgroundColor, rowGap } = getComputedStyle(box);
      return {
        look: { fontSize, fontWeight, letterSpacing, color, textAlign, backgroundColor, rowGap },
        x: (first.left + first.right) / 2,
        y: (first.top + last.bottom) / 2,
        top: above ? rect(above).bottom : 0,
        bottom: below ? rect(below).top : innerHeight,
        scrolls: box.parentElement.scrollHeight > box.parentElement.clientHeight,
      };
    },
    [above, below],
  );

test('every empty screen has one look, in the middle of its free room', async () => {
  const touch = { hasTouch: true, isMobile: true };
  const table = { id: 'a', x: 1100, y: 200, k: 2, p: 1 };
  const group = { id: 1, n: 'Rossi', t: '21:00', d: 90, p: 8, r: '', sh: 'A' };
  for (const colorScheme of ['light', 'dark']) {
    for (const [width, height] of [
      [412, 892],
      [1280, 800],
    ]) {
      const tablet = width > 1000;
      const openWith = (res) =>
        openApp(browser, {
          viewport: { width, height },
          device: { ...touch, colorScheme },
          init: [(s) => localStorage.setItem('simSale2', s), JSON.stringify({ tables: [table], res })],
        });
      const looks = {};
      const { page, context, errors } = await openWith([]);
      await tab(page, 'Prenotazioni').click();
      const under = tablet ? '.tabbar' : '.bookings-actions';
      looks.bookings = await emptyLook(panelOf(page, 'Prenotazioni'), '.bookings-head', under);
      await tab(page, 'Serata').click();
      looks.evening = await emptyLook(panelOf(page, 'Serata'), null, '.tabbar');
      await tab(page, 'Altro').click();
      await page.getByRole('button', { name: /^Serate salvate/ }).click();
      const add = await page.getByRole('button', { name: 'Nuova serata', exact: true }).boundingBox();
      looks.evenings = await emptyLook(panelOf(page, 'Altro'), '.more-page .shared-head', tablet ? null : '.tabbar');
      assert.deepEqual(errors, []);
      await context.close();

      const served = await openWith([group]);
      await tab(served.page, 'Serata').click();
      await panelOf(served.page, 'Serata').getByRole('radio', { name: 'Spostamenti', exact: true }).click();
      looks.moves = await emptyLook(panelOf(served.page, 'Serata'), '.moves ul', tablet ? null : '.tabbar');
      const side = tablet && (await served.page.locator('.evening-side').boundingBox());
      await served.context.close();

      const middle = { bookings: width / 2, evening: width / 2, evenings: add.x + add.width / 2, moves: width / 2 };
      if (side) middle.moves = side.x + side.width / 2;
      for (const [name, { look, x, y, top, bottom, scrolls }] of Object.entries(looks)) {
        const where = `${name} ${width} ${colorScheme}`;
        assert.deepEqual(look, looks.evening.look, where);
        assert.ok(Math.abs(x - middle[name]) <= 1, `${where}: ${x}`);
        // The lists keep a few points more under them, where they fade.
        // The panel of a tablet ends its margin above its own edge.
        const end = side && name === 'moves' ? side.y + side.height - 18 : bottom;
        assert.ok(Math.abs(y - (top + end) / 2) <= 16, `${where}: ${y} between ${top} and ${end}`);
        assert.equal(scrolls, false, where);
      }
      assert.equal(looks.evening.look.fontSize, '17px');
    }
  }
});

test('a button that is off fades whole, the same way everywhere', async () => {
  const group = { id: 1, n: 'Rossi', p: 4, t: '20:30', d: 120, r: '' };
  const evening = (res, section, stock = null) => JSON.stringify({ tables: [], res, section, sim: { stock } });
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const opacity = (locator) => locator.evaluate((e) => getComputedStyle(e).opacity);
  /** What draws the main button: its box, or its halves when one is off. */
  const painted = (page) =>
    page.locator('.split:visible').evaluate((box) =>
      [box, ...box.children].map((e) => {
        const drawn = getComputedStyle(e, e === box ? undefined : '::before');
        if (e !== box && drawn.content === 'none') return null;
        return [drawn.backgroundColor, drawn.boxShadow];
      }),
    );
  for (const colorScheme of ['light', 'dark']) {
    for (const viewport of SIZES) {
      const open = (state) =>
        openApp(browser, {
          viewport,
          device: { colorScheme },
          init: [(s) => localStorage.setItem('simSale2', s), state],
        });
      const where = `${colorScheme}, ${viewport.width}`;

      const some = await open(evening([group], 'bookings'));
      await tab(some.page, 'Prenotazioni').click();
      const whole = await painted(some.page);
      assert.deepEqual(whole.slice(1), [null, null], where);
      await some.context.close();

      const none = await open(evening([], 'bookings'));
      const { page } = none;
      await tab(page, 'Prenotazioni').click();
      const off = { main: await opacity(button(page, 'Disponi i tavoli')) };
      assert.notEqual(off.main, '1');
      // Only its own half: the arrow beside it is on, as wine as ever.
      assert.equal(await opacity(button(page, 'Opzioni per disporre')), '1');
      const [box, ...halves] = await painted(page);
      assert.deepEqual(box, [await background(page), 'none'], where);
      assert.deepEqual(halves, [whole[0], whole[0]], where);
      off.secondary = await opacity(button(page, 'Elenco dai tavoli in pianta'));
      await button(page, 'Altre azioni').click();
      off.menu = await opacity(page.getByRole('menuitem', { name: 'Elenco dai tavoli in pianta' }));
      await page.keyboard.press('Escape');
      await tab(page, 'Pianta').click();
      off.tool = await opacity(button(page, 'Annulla'));
      if (viewport.width < 900) await button(page, 'Opzioni per disporre').click();
      off.round = await opacity(button(page, 'Un tavolo in meno'));
      for (const [name, found] of Object.entries(off)) assert.equal(found, off.main, `${name}, ${where}`);
      assert.deepEqual([...some.errors, ...none.errors], []);
      await none.context.close();
    }
  }
});

test('the font is inside the page', async () => {
  const { page, context } = await openApp(browser);
  assert.ok(await page.evaluate(() => document.fonts.ready.then(() => document.fonts.check('16px Inter'))));
  // check() is true for an unknown family too: the face itself must have loaded.
  assert.ok(
    await page.evaluate(() =>
      [...document.fonts].some((f) => f.family.replaceAll('"', '') === 'Inter' && f.status === 'loaded'),
    ),
  );
  await context.close();
});

test('the back button returns to Live, then has nothing left to do', async () => {
  const { page, context } = await openApp(browser);
  await tab(page, 'Altro').click();
  assert.equal(await page.evaluate(() => window.appBack()), true);
  await assertOpen(page, 'Live');
  assert.equal(await page.evaluate(() => window.appBack()), false);
  await context.close();
});

test('a tablet held upright asks to be turned, and keeps the section', async () => {
  const { page, context, errors } = await openApp(browser, {
    viewport: { width: 1280, height: 800 },
    device: { hasTouch: true, isMobile: true },
  });
  const message = page.getByText('Gira il tablet');
  await tab(page, 'Serata').click();
  assert.equal(await message.isVisible(), false);

  await page.setViewportSize({ width: 800, height: 1280 });
  await message.waitFor();
  assert.equal(await page.getByRole('tab').count(), 0);
  assert.equal(await page.getByRole('tabpanel').count(), 0);

  await page.setViewportSize({ width: 1280, height: 800 });
  await message.waitFor({ state: 'hidden' });
  await assertOpen(page, 'Serata');
  assert.deepEqual(errors, []);
  await context.close();
});

test('no turn message with a mouse, or on a phone', async () => {
  for (const options of [
    { viewport: { width: 800, height: 1280 } },
    { viewport: { width: 412, height: 892 }, device: { hasTouch: true, isMobile: true } },
  ]) {
    const { page, context } = await openApp(browser, options);
    assert.equal(await page.getByText('Gira il tablet').isVisible(), false);
    assert.equal(await page.getByRole('tab').count(), 5);
    await context.close();
  }
});

const barWidth = async (page) => (await page.getByRole('tablist').boundingBox()).width;

test('on a touch screen the keyboard shrinking the window does not change the view', async () => {
  for (const [touch, width] of [
    [true, 440],
    [false, 1280 - 2 * 12],
  ]) {
    const { page, context } = await openApp(browser, {
      viewport: { width: 1280, height: 420 },
      device: { hasTouch: touch, isMobile: touch, screen: { width: 1280, height: 800 } },
    });
    assert.deepEqual(await page.evaluate(() => [screen.height, window.innerHeight]), [800, 420]);
    assert.equal(await barWidth(page), width, touch ? 'tablet view' : 'phone view');
    await context.close();
  }
});

test('the arrows, Home and End move between the tabs', async () => {
  const { page, context, errors } = await openApp(browser);
  await tab(page, 'Pianta').focus();
  for (const [key, name] of [
    ['ArrowRight', 'Prenotazioni'],
    ['End', 'Altro'],
    ['ArrowRight', 'Live'],
    ['ArrowLeft', 'Altro'],
    ['Home', 'Live'],
  ]) {
    await page.keyboard.press(key);
    await assertOpen(page, name);
    assert.ok(await tab(page, name).evaluate((e) => e === document.activeElement), `${key} focuses ${name}`);
  }
  // The Tab key enters the bar on the open section only.
  assert.deepEqual(await page.getByRole('tab').evaluateAll((all) => all.map((e) => e.tabIndex)), [0, -1, -1, -1, -1]);
  assert.deepEqual(errors, []);
  await context.close();
});

/** A page as Claude runs it: the data comes from window.claude.hot. */
const insideClaude = ([data, stored]) => {
  if (stored) localStorage.setItem('simSale2', stored);
  window.claude = { hot: { ready: (start) => start(data), snapshot: (get) => (window.__snapshot = get) } };
};

test('inside Claude: starts from the data the page was given, and offers its state', async () => {
  const data = {
    tables: [{ x: 1600, y: 800, k: 2, h: [1, 1], p: 1 }],
    res: [{ id: 1, n: 'Rossi', t: '20:30', p: 6, d: 120, r: '' }],
    tab: 'sim',
  };
  const { page, context, errors } = await openApp(browser, { live: true, init: [insideClaude, [data]] });
  await assertOpen(page, 'Live');
  assert.equal(await page.evaluate(() => window.__snapshot().res[0].n), 'Rossi');
  assert.deepEqual(errors, []);
  await context.close();
});

test('inside Claude: with no data the page was given, it opens what this device saved', async () => {
  const stored = JSON.stringify({ tables: [], res: [{ id: 1, n: 'Bianchi' }], tab: 'bookings' });
  const { page, context, errors } = await openApp(browser, { live: true, init: [insideClaude, [{}, stored]] });
  await assertOpen(page, 'Live');
  assert.equal(await page.evaluate(() => window.__snapshot().res[0].n), 'Bianchi');
  assert.deepEqual(errors, []);
  await context.close();
});

const bar = (page) =>
  page.getByRole('tablist').evaluate((e) => ({
    shown: getComputedStyle(e).backdropFilter,
    own: e.style.backdropFilter,
    height: e.getBoundingClientRect().height,
  }));
const refracting = (page) =>
  page.waitForFunction(() =>
    getComputedStyle(document.querySelector('[role=tablist]')).backdropFilter.startsWith('url('),
  );
const released = (page) => page.waitForFunction(() => !document.querySelector('[role=tablist]').style.backdropFilter);

async function transparency(page) {
  const cdp = await page.context().newCDPSession(page);
  return (value) =>
    cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value }] });
}

test('floating controls refract at the edge, and turn solid with reduced transparency', async () => {
  const { page, context } = await openApp(browser, { viewport: SIZES[0] });
  await refracting(page);
  assert.equal((await bar(page)).height, 66);
  const reduce = await transparency(page);
  await reduce('reduce');
  await released(page);
  assert.equal((await bar(page)).shown, 'none');
  await reduce('no-preference');
  await refracting(page);
  await context.close();
});

test('the refraction starts when reduced transparency is turned off', async () => {
  let reduce;
  const { page, context } = await openApp(browser, {
    routes: async (p) => {
      reduce = await transparency(p);
      await reduce('reduce');
    },
  });
  assert.deepEqual([(await bar(page)).shown, (await bar(page)).own], ['none', '']);
  await reduce('no-preference');
  await refracting(page);
  await context.close();
});
