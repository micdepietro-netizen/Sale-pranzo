// The sheets of a phone close by dragging their handle or heading down.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { MODULE, shape } from '../../src/tables/shape.js';
import browserHelpers from '../browser.cjs';

const { fingers, launch, openApp } = browserHelpers;

const SIZES = [
  { viewport: { width: 360, height: 740 }, device: { hasTouch: true, isMobile: true } },
  { viewport: { width: 412, height: 892 }, device: { hasTouch: true, isMobile: true } },
];
const [SMALL, PHONE] = SIZES;
const TABLET = { viewport: { width: 1280, height: 800 }, device: { hasTouch: true, isMobile: true } };

let browser;
before(async () => {
  // The view is tested with a strip of plan over the sheet: see browser.cjs.
  browser = Object.assign(await launch(), { shortSheet: true });
});
after(async () => {
  await browser.close();
});

const panel = (page) => page.getByRole('dialog');
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const table = (page, id) => page.locator(`[data-table="${id}"]`);
const touched = (page) => page.locator('[data-table][aria-pressed="true"]').count();
const active = (page) => page.evaluate(() => document.activeElement.getAttribute('aria-label'));
const focused = (page) => page.evaluate(() => document.activeElement.outerHTML.slice(0, 80));
const view = (page) =>
  page
    .locator('.plan-section svg > g')
    .first()
    .evaluate((g) => g.style.transform);
const pause = (page, ms) => page.waitForTimeout(ms);
const settled = async (page) => {
  await pause(page, 50);
  await page.waitForFunction(() => document.getAnimations().every((a) => a.animationName === 'problem-pulse'));
};

/** The phone with the sheet of a touched table. */
async function open(options = PHONE) {
  const app = await openApp(browser, options);
  const box = await table(app.page, 'Q2').locator('.top').boundingBox();
  const touch = await fingers(app.page);
  await touch.doubleTap({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  await settled(app.page);
  return { ...app, touch };
}

const box = (page) => panel(page).boundingBox();
/** The point of the handle, over the heading. */
async function handle(page) {
  const b = await box(page);
  return { x: b.x + b.width / 2, y: b.y + 8 };
}
const down = (p, dy) => ({ x: p.x, y: p.y + dy });

/** Puts a finger down and moves it, slowly, without lifting it. */
async function hold(page, touch, from, dy, steps = 6) {
  await touch.start(from);
  for (let i = 1; i <= steps; i++) {
    await pause(page, 30);
    await touch.move(down(from, (dy * i) / steps));
  }
}
/** A drag that stops before the finger lifts, so it is no flick. */
async function drag(page, touch, from, dy) {
  await hold(page, touch, from, dy);
  await pause(page, 150);
  await touch.end();
  await settled(page);
}

/** A drag of 16 ms for each step, however busy the machine is. */
async function flick(page, from, dy, steps = 3) {
  const cdp = await page.context().newCDPSession(page);
  const start = Date.now() / 1000;
  const send = (type, i) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      timestamp: start + i * 0.016,
      touchPoints: type === 'touchEnd' ? [] : [{ id: 1, ...down(from, (dy * i) / steps) }],
    });
  await send('touchStart', 0);
  for (let i = 1; i <= steps; i++) await send('touchMove', i);
  await send('touchEnd', steps);
}

async function closed(page) {
  await settled(page);
  assert.equal(await panel(page).count(), 0);
}
async function at(page, y) {
  await settled(page);
  assert.equal(await panel(page).count(), 1);
  assert.equal((await box(page)).y, y);
}

test('past half of the sheet closes it as the X does', async () => {
  for (const options of SIZES) {
    const { page, context, errors, touch } = await open(options);
    const b = await box(page);
    const from = await handle(page);
    // Short of half it goes back, past a third too.
    await drag(page, touch, from, b.height * 0.45);
    await at(page, b.y);
    await hold(page, touch, from, b.height * 0.55);
    // It follows the finger.
    assert.ok(Math.abs((await box(page)).y - b.y - b.height * 0.55) < 2);
    await pause(page, 150);
    await touch.end();
    await closed(page);
    assert.equal(await touched(page), 0);
    const left = await focused(page);
    assert.deepEqual(errors, []);
    await context.close();

    const byX = await open(options);
    await byX.touch.tap(await middle(button(panel(byX.page), 'Chiudi')));
    await closed(byX.page);
    assert.equal(left, await focused(byX.page));
    await byX.context.close();
  }
});

test('the heading drags too, and a short drag puts the sheet back', async () => {
  for (const options of SIZES) {
    const { page, context, touch } = await open(options);
    const b = await box(page);
    const heading = await panel(page).getByRole('heading').boundingBox();
    const from = { x: heading.x + 10, y: heading.y + heading.height / 2 };
    await hold(page, touch, from, 40);
    assert.ok(Math.abs((await box(page)).y - b.y - 40) < 2);
    await pause(page, 150);
    await touch.end();
    await at(page, b.y);
    await drag(page, touch, await handle(page), b.height * 0.28);
    await at(page, b.y);
    await drag(page, touch, from, b.height * 0.6);
    await closed(page);
    await context.close();
  }
});

test('the whole band over the heading is at least 44 px high', async () => {
  const { page, context, touch } = await open();
  const b = await box(page);
  for (const y of [2, 26, 46]) {
    const from = { x: b.x + 40, y: b.y + y };
    await hold(page, touch, from, 30);
    assert.ok((await box(page)).y > b.y + 20, `no drag from ${y}`);
    await touch.end();
    await settled(page);
  }
  await context.close();
});

test('a quick flick down closes it', async () => {
  for (const options of SIZES) {
    const { page, context } = await open(options);
    await flick(page, await handle(page), 70);
    await closed(page);
    await context.close();
  }
});

test('a flick back up puts it back, however far it was dragged', async () => {
  for (const options of SIZES) {
    const { page, context } = await open(options);
    const b = await box(page);
    const from = await handle(page);
    // Down past half of the sheet, then quickly up, still past a third.
    const cdp = await page.context().newCDPSession(page);
    const start = Date.now() / 1000;
    const send = (type, ms, dy) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        timestamp: start + ms / 1000,
        touchPoints: type === 'touchEnd' ? [] : [{ id: 1, ...down(from, dy) }],
      });
    await send('touchStart', 0, 0);
    await send('touchMove', 200, b.height * 0.6);
    await send('touchMove', 400, b.height * 0.6);
    await send('touchMove', 430, b.height * 0.5);
    await send('touchMove', 460, b.height * 0.4);
    await send('touchEnd', 460, 0);
    await at(page, b.y);
    await context.close();
  }
});

test('a drag up gives a little and returns', async () => {
  const { page, context, touch } = await open();
  const b = await box(page);
  await hold(page, touch, await handle(page), -200);
  const up = b.y - (await box(page)).y;
  assert.ok(up > 0 && up <= 30, `${up}`);
  await touch.end();
  await at(page, b.y);
  await context.close();
});

test('a second finger or a cancelled touch puts it back', async () => {
  const { page, context, touch } = await open();
  const b = await box(page);
  const from = await handle(page);
  const first = down(from, b.height * 0.6);
  const other = { x: 60, y: 250, id: 2 };
  const before = await view(page);
  await hold(page, touch, from, b.height * 0.6);
  await touch.start({ ...first, id: 1 }, other);
  await settled(page);
  assert.equal((await box(page)).y, b.y);
  await touch.move({ ...down(first, 40), id: 1 }, { ...other, y: 320 });
  await touch.end();
  await at(page, b.y);
  assert.equal(await view(page), before);

  await hold(page, touch, from, b.height * 0.6);
  await touch.cancel();
  await at(page, b.y);
  await context.close();
});

test('the next tap counts, even right after a quick drag', async () => {
  const { page, context, touch } = await open();
  const x = await middle(button(panel(page), 'Chiudi'));
  const from = await handle(page);
  await touch.drag(from, down(from, -80), 3);
  await pause(page, 100);
  await touch.tap(x);
  await closed(page);
  await context.close();
});

test('the X is not a place to drag from, and still closes', async () => {
  const { page, context, touch } = await open();
  const b = await box(page);
  const x = await button(panel(page), 'Chiudi').boundingBox();
  const from = { x: x.x + x.width / 2, y: x.y + x.height / 2 };
  await hold(page, touch, from, b.height * 0.6);
  assert.equal((await box(page)).y, b.y);
  await touch.end();
  await settled(page);
  await touch.tap(from);
  await closed(page);
  await context.close();
});

test('the content scrolls and never closes the sheet', async () => {
  // Low enough that the content does not fit.
  const { page, context, touch } = await openBooking({ ...SMALL, viewport: { width: 360, height: 560 } });
  const b = await box(page);
  const body = panel(page).getByRole('group').first();
  const scrolled = () => body.evaluate((e) => e.closest('.panel-body').scrollTop);
  const from = { x: b.x + 20, y: b.y + b.height - 40 };
  await touch.drag(from, down(from, -150), 10);
  await pause(page, 500);
  assert.ok((await scrolled()) > 0);
  await touch.drag(down(from, -200), from, 10);
  await at(page, b.y);
  await context.close();
});

const booked = {
  init: [
    (s) => localStorage.setItem('simSale2', s),
    JSON.stringify({
      tables: [{ x: 1600, y: 800, k: 2, h: [1, 1], p: 1 }],
      res: [{ id: 1, n: 'Rossi', p: 6, t: '20:30', d: 120, r: '' }],
    }),
  ],
};

/** The phone with the sheet of a group. */
async function openBooking(options = PHONE) {
  const app = await openApp(browser, { ...options, ...booked });
  await app.page.getByRole('tab', { name: 'Prenotazioni', exact: true }).click();
  const row = app.page.getByRole('button', { name: /Rossi/ });
  const touch = await fingers(app.page);
  const b = await row.boundingBox();
  await touch.tap({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
  await settled(app.page);
  return { ...app, touch, row };
}

const name = (page) => panel(page).getByRole('textbox', { name: 'Nome' });
async function middle(locator) {
  const b = await locator.boundingBox();
  return { x: b.x + 30, y: b.y + b.height / 2 };
}
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')).res[0]);

test('the sheet of a group closes, and the row gets the focus back', async () => {
  for (const options of SIZES) {
    const { page, context, touch, row, errors } = await openBooking(options);
    const b = await box(page);
    await drag(page, touch, await handle(page), b.height * 0.6);
    await closed(page);
    assert.ok(await row.evaluate((e) => e === document.activeElement));
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('a tap on the name edits it, and a drag on the edited name stays put', async () => {
  const { page, context, touch } = await openBooking();
  const b = await box(page);
  await touch.tap(await middle(name(page)));
  assert.equal(await active(page), 'Nome');
  await hold(page, touch, await middle(name(page)), b.height * 0.6);
  assert.equal((await box(page)).y, b.y);
  await touch.end();
  await at(page, b.y);
  await context.close();
});

test('a drag that begins on the name, not being edited, closes', async () => {
  const { page, context, touch } = await openBooking();
  const b = await box(page);
  await drag(page, touch, await middle(name(page)), b.height * 0.6);
  await closed(page);
  await context.close();
});

test('a name written and not yet saved is saved, as with the X', async () => {
  const { page, context, touch } = await openBooking();
  const b = await box(page);
  await touch.tap(await middle(name(page)));
  await name(page).fill('Bianchi');
  assert.equal((await saved(page)).n, 'Rossi');
  await drag(page, touch, await handle(page), b.height * 0.6);
  await closed(page);
  assert.equal((await saved(page)).n, 'Bianchi');
  await context.close();
});

/** The options of arranging, in Pianta or in Prenotazioni. */
async function openOptions(section, options = PHONE) {
  const app = await openApp(browser, options);
  await app.page.getByRole('tab', { name: section, exact: true }).click();
  const arrow = button(app.page, 'Opzioni per disporre');
  await arrow.tap();
  await settled(app.page);
  return { ...app, touch: await fingers(app.page), arrow };
}

test('the options of arranging close in Pianta and in Prenotazioni', async () => {
  for (const section of ['Pianta', 'Prenotazioni']) {
    for (const options of SIZES) {
      const { page, context, touch, arrow, errors } = await openOptions(section, options);
      const b = await box(page);
      await drag(page, touch, await handle(page), b.height * 0.2);
      await at(page, b.y);
      await drag(page, touch, await middle(panel(page).getByRole('heading')), b.height * 0.6);
      await closed(page);
      assert.ok(await arrow.evaluate((e) => e === document.activeElement));
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});

test('back and Escape during the drag close the sheet once', async () => {
  for (const during of ['drag', 'slide']) {
    for (const key of ['back', 'Escape']) {
      const { page, context, touch, errors, row } = await openBooking();
      const b = await box(page);
      await hold(page, touch, await handle(page), b.height * 0.6);
      await pause(page, 150);
      if (during === 'slide') await touch.end();
      if (key === 'back') assert.equal(await page.evaluate(() => window.appBack()), true);
      else await page.keyboard.press('Escape');
      if (during === 'drag') await touch.end();
      await pause(page, 500);
      assert.equal(await panel(page).count(), 0, `${key} during the ${during}`);
      // One step back only: still in the section.
      const tab = page.getByRole('tab', { name: 'Prenotazioni', exact: true });
      assert.equal(await tab.getAttribute('aria-selected'), 'true');
      // The next sheet is where it should be, and stays.
      await row.tap();
      await pause(page, 500);
      await at(page, b.y);
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});

test('a table touched while the sheet slides away is marked, and no sheet comes back', async () => {
  const { page, context, touch, errors } = await open();
  const other = await table(page, 'Q6').locator('.top').boundingBox();
  const b = await box(page);
  await hold(page, touch, await handle(page), b.height * 0.6);
  await pause(page, 150);
  await touch.end();
  await touch.tap({ x: other.x + other.width / 2, y: other.y + other.height / 2 });
  await pause(page, 500);
  await settled(page);
  assert.equal(await panel(page).count(), 0);
  assert.equal(await table(page, 'Q6').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(errors, []);
  await context.close();
});

test('the plan does not move while the sheet follows the finger', async () => {
  const { page, context, touch } = await open(SMALL);
  const before = await view(page);
  const top = await panel(page).evaluate((e) => [e.offsetTop, e.offsetHeight]);
  const b = await box(page);
  const from = await handle(page);
  await hold(page, touch, from, b.height * 0.6);
  assert.equal(await view(page), before);
  // Moved by a transform only: the sheet is laid out where it was.
  assert.deepEqual(await panel(page).evaluate((e) => [e.offsetTop, e.offsetHeight]), top);
  await touch.move(down(from, 20));
  assert.equal(await view(page), before);
  await touch.end();
  await settled(page);
  assert.equal(await view(page), before);
  await context.close();
});

test('a sheet lowered by a table being dragged does not react', async () => {
  const { page, context, touch } = await open();
  const t = await table(page, 'Q2').locator('.top').boundingBox();
  const finger = { x: t.x + t.width / 2, y: t.y + t.height / 2, id: 1 };
  await touch.start(finger);
  await touch.move({ ...finger, y: finger.y + 30 });
  await pause(page, 300);
  const low = await box(page);
  const second = { x: low.x + low.width / 2, y: low.y + 20, id: 2 };
  await touch.start({ ...finger, y: finger.y + 30 }, second);
  await touch.move({ ...finger, y: finger.y + 30 }, { ...second, y: second.y + 60 });
  assert.equal(Math.round((await box(page)).y), Math.round(low.y));
  await touch.end();
  assert.equal(await panel(page).count(), 1);
  await context.close();
});

test('with reduced motion it follows the finger and closes at once', async () => {
  const { page, context, touch } = await open({ ...PHONE, device: { ...PHONE.device, reducedMotion: 'reduce' } });
  const b = await box(page);
  const from = await handle(page);
  await hold(page, touch, from, 40);
  assert.ok(Math.abs((await box(page)).y - b.y - 40) < 2);
  await pause(page, 150);
  await touch.end();
  await pause(page, 20);
  assert.equal((await box(page)).y, b.y);
  await hold(page, touch, from, b.height * 0.6);
  await pause(page, 150);
  await touch.end();
  await pause(page, 20);
  assert.equal(await panel(page).count(), 0);
  await context.close();
});

test('on a tablet the panels do not move', async () => {
  const { page, context, touch } = await open(TABLET);
  const b = await box(page);
  const heading = await middle(panel(page).getByRole('heading'));
  for (const from of [heading, { x: b.x + b.width / 2, y: b.y + 8 }]) {
    await hold(page, touch, from, b.height * 0.7);
    assert.equal((await box(page)).y, b.y);
    await touch.end();
  }
  await at(page, b.y);
  await context.close();
});

const withTables = (tables) => ({
  init: [(s) => localStorage.setItem('simSale2', s), JSON.stringify({ tables, res: [] })],
});
/** A long table of Quadrata that a phone shows smaller while its sheet is up. */
const LONG = { x: 1800, y: 800, sh: 'L', k: 6, a: 3, rot: 1, h: [1, 1], p: null };

test('a dragged away sheet gives the view back once, when it closes', async () => {
  for (const size of SIZES) {
    const app = await openApp(browser, { ...size, ...withTables([LONG]) });
    const { page, context, errors } = app;
    const touch = await fingers(page);
    await settled(page);
    const home = await view(page);
    // The first module: the middle of an L is empty floor.
    const [i, j] = shape(LONG).c[0];
    const point = await page.locator('.plan-section svg > g').evaluate(
      (g, [x, y]) => {
        const p = new DOMPoint(x, y).matrixTransform(g.getScreenCTM());
        return { x: p.x, y: p.y };
      },
      [LONG.x + MODULE * (i + 0.5), LONG.y + MODULE * (j + 0.5)],
    );
    await touch.doubleTap(point);
    await settled(page);
    assert.equal(await panel(page).count(), 1);
    const shown = await view(page);
    assert.notEqual(shown, home);
    // Every view from here on, and whether the sheet was still there.
    await page.evaluate(() => {
      const g = document.querySelector('.plan-section svg > g');
      window.views = [];
      new MutationObserver(() => {
        const next = g.style.transform;
        if (next !== window.views.at(-1)?.[0]) window.views.push([next, !!document.querySelector('[role="dialog"]')]);
      }).observe(g, { attributes: true });
    });
    const b = await box(page);
    await hold(page, touch, await handle(page), b.height * 0.6);
    assert.equal(await view(page), shown);
    await pause(page, 150);
    await touch.end();
    await closed(page);
    assert.equal(await view(page), home);
    const seen = await page.evaluate(() => window.views.filter(([v], i, all) => i === 0 || v !== all[i - 1][0]));
    assert.deepEqual(
      seen.filter(([v]) => v !== shown),
      [[home, false]],
    );
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('the sheet of the arranging options never moves the view', async () => {
  for (const size of SIZES) {
    const { page, context, errors } = await openApp(browser, { ...size, ...withTables([]) });
    const touch = await fingers(page);
    await settled(page);
    // A view of the person, which is not the one of a room.
    // Slowly: after a fling Chromium swallows the next tap.
    await hold(page, touch, { x: 60, y: 200 }, 40);
    await pause(page, 150);
    await touch.end();
    await settled(page);
    const own = await view(page);
    await button(page, 'Opzioni per disporre').tap();
    await settled(page);
    assert.equal(await view(page), own);
    const b = await box(page);
    await drag(page, touch, await handle(page), b.height * 0.6);
    await closed(page);
    assert.equal(await view(page), own);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('on a tablet the view stays where the panel of a table left it', async () => {
  const { page, context, errors } = await openApp(browser, TABLET);
  const touch = await fingers(page);
  await settled(page);
  // Pushed under the right panel, then touched there.
  const under = await table(page, 'Q2').locator('.top').boundingBox();
  await touch.drag({ x: 100, y: 700 }, { x: 100 + 1050 - under.x, y: 700 });
  await settled(page);
  const pushed = await view(page);
  await touch.doubleTap(await middle(table(page, 'Q2').locator('.top')));
  await settled(page);
  const revealed = await view(page);
  assert.notEqual(revealed, pushed);
  await button(panel(page), 'Chiudi').tap();
  await settled(page);
  assert.equal(await view(page), revealed);
  assert.deepEqual(errors, []);
  await context.close();
});
