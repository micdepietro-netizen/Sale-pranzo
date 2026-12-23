// The shell of the app: the four sections, the bottom bar, the saved section,
// the theme, the embedded font, the back button and the upright tablet message.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { launch, openApp } = browserHelpers;

const NAMES = ['Pianta', 'Prenotazioni', 'Serata', 'Altro'];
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
  test(`four sections that never scroll the page, at ${viewport.width} x ${viewport.height}`, async () => {
    const { page, context, errors } = await openApp(browser, { viewport });
    assert.equal(await page.getByRole('tab').count(), 4);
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

test('after a reload the same section is open', async () => {
  const { page, context, errors } = await openApp(browser);
  await tab(page, 'Prenotazioni').click();
  await page.reload();
  await assertOpen(page, 'Prenotazioni');
  assert.equal((await saved(page)).tab, 'bookings');
  assert.deepEqual(errors, []);
  await context.close();
});

test("a state of today's page opens on its section, with every table and the evening 31/12", async () => {
  const old = { ver: 6, p: {}, tables: [{ id: 'a', x: 700, y: 700, k: 2 }], res: [], tab: 'sim' };
  const { page, context, errors } = await openApp(browser, {
    init: [(s) => localStorage.getItem('simSale2') ?? localStorage.setItem('simSale2', s), JSON.stringify(old)],
  });
  await assertOpen(page, 'Serata');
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

test('the back button returns to Pianta, then has nothing left to do', async () => {
  const { page, context } = await openApp(browser);
  await tab(page, 'Altro').click();
  assert.equal(await page.evaluate(() => window.appBack()), true);
  await assertOpen(page, 'Pianta');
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
    assert.equal(await page.getByRole('tab').count(), 4);
    await context.close();
  }
});

const backdrop = (page) =>
  page.getByRole('tablist').evaluate((e) => [getComputedStyle(e).backdropFilter, e.getBoundingClientRect().height]);

test('floating controls refract at the edge, and turn solid with reduced transparency', async () => {
  const { page, context } = await openApp(browser, { viewport: SIZES[0] });
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[role=tablist]')).backdropFilter !== '');
  const [filter, height] = await backdrop(page);
  assert.match(filter, /^url\(/);
  assert.equal(height, 66);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
  });
  assert.equal((await backdrop(page))[0], 'none');
  await context.close();
});
