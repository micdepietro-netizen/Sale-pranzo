// A quick drag must not leave the next tap unheard: left to itself, Chromium
// takes it for a fling and swallows the tap, also with touch-action none.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { fingers, idle, launch, openApp } = browserHelpers;

const PHONE = { viewport: { width: 412, height: 892 }, device: { hasTouch: true, isMobile: true } };
const TABLET = { viewport: { width: 1280, height: 800 }, device: { hasTouch: true, isMobile: true } };
/** An empty spot of the plan, clear of the tables and of the controls. */
const EMPTY = { x: 390, y: 300 };

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const button = (page, name) => page.getByRole('button', { name, exact: true });
const tab = (page, name) => page.getByRole('tab', { name });
const view = (page) =>
  page
    .locator('.section:not([hidden]) .plan > g')
    .first()
    .evaluate((g) => g.style.transform);
const centre = async (locator) => {
  const b = await locator.boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
/** A drag over at once: three moves and the finger is gone. */
const quick = (touch, from, dx, dy) => touch.drag(from, { x: from.x + dx, y: from.y + dy }, 3);

async function app(options = PHONE) {
  const opened = await openApp(browser, options);
  return { ...opened, touch: await fingers(opened.page) };
}

/** Taps a button right after a drag, and says whether it heard. */
async function heard(page, touch, locator) {
  // The element, as a click may rename it or open a dialog with the same name.
  const target = await locator.elementHandle();
  await target.evaluate((e) => e.addEventListener('click', () => (e.dataset.heard = '1'), { once: true }));
  await touch.tap(await centre(locator));
  await page.waitForTimeout(100);
  return (await target.getAttribute('data-heard')) === '1';
}

test('after a quick pan of the plan the next tap is heard, and the plan has moved', async () => {
  for (const options of [PHONE, TABLET]) {
    const { page, context, errors, touch } = await app(options);
    const start = await view(page);
    await quick(touch, EMPTY, -100, -80);
    assert.notEqual(await view(page), start);
    assert.ok(await heard(page, touch, button(page, 'Aggiungi tavolo')));
    assert.equal(await button(page, 'Aggiungi tavolo').getAttribute('aria-pressed'), 'true');
    await quick(touch, EMPTY, 60, 40);
    assert.ok(await heard(page, touch, tab(page, 'Prenotazioni')));
    assert.equal(await tab(page, 'Prenotazioni').getAttribute('aria-selected'), 'true');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('after a quick pinch the plan has zoomed and the next tap is heard', async () => {
  const { page, context, touch } = await app();
  const start = await view(page);
  const two = (d) => [
    { x: 200 - d, y: 350, id: 1 },
    { x: 200 + d, y: 350, id: 2 },
  ];
  await touch.start(two(40)[0]);
  await touch.start(...two(40));
  for (const d of [70, 100, 130]) await touch.move(...two(d));
  await touch.end();
  assert.notEqual(await view(page), start);
  assert.ok(await heard(page, touch, button(page, 'Aggiungi tavolo')));
  await context.close();
});

/** How long after the drag the tap comes: at once, and when a fling would still run. */
const WAITS = [50, 300];

test('after a quick pan of either plan a tap is heard, 50 and 300 ms later', async () => {
  for (const wait of WAITS) {
    const { page, context, touch } = await app();
    for (const [section, from, name] of [
      ['Pianta', EMPTY, 'Aggiungi tavolo'],
      ['Serata', { x: 200, y: 400 }, 'Avvia animazione'],
    ]) {
      await tab(page, section).tap();
      const start = await view(page);
      await quick(touch, from, -100, -80);
      assert.notEqual(await view(page), start, `${section} did not pan`);
      await page.waitForTimeout(wait);
      assert.ok(await heard(page, touch, button(page, name)), `${section}, ${wait} ms`);
    }
    await context.close();
  }
});

test('after a quick drag on the chart of Serata the next tap is heard', async () => {
  const { page, context, touch } = await app();
  await tab(page, 'Serata').tap();
  const slider = page.getByRole('slider');
  const b = await slider.boundingBox();
  const time = await slider.getAttribute('aria-valuetext');
  await quick(touch, { x: b.x + 20, y: b.y + b.height / 2 }, b.width - 60, 0);
  await page.waitForTimeout(100);
  assert.notEqual(await slider.getAttribute('aria-valuetext'), time);
  assert.ok(await heard(page, touch, button(page, 'Avvia animazione')));
  await context.close();
});

test('after a quick swipe of a saved evening the next tap deletes it', async () => {
  const { page, context, touch } = await app();
  await tab(page, 'Altro').tap();
  await button(page, 'Salva').tap();
  await idle(page);
  await page.getByRole('button', { name: /^Serate salvate/ }).tap();
  const row = page.locator('.evening-row').first();
  const b = await row.boundingBox();
  await quick(touch, { x: b.x + b.width - 80, y: b.y + b.height / 2 }, -200, 0);
  await page.waitForTimeout(250);
  assert.ok(await heard(page, touch, button(page, 'Elimina')));
  await page.getByRole('dialog', { name: /^Eliminare la serata/ }).waitFor();
  await context.close();
});
