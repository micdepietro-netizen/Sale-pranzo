// Small tablets: nothing covers the plan, words stay whole.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { generateReservations } from '../../src/reservations/generate.js';
import { DEFAULT_GEN } from '../../src/state/defaults.js';
import browserHelpers from '../browser.cjs';

const { launch, openApp } = browserHelpers;

/** A window and the screen around it, which has the system bars too. */
const size = (width, height, screen) => ({ width, height, screen });
const SIZES = [
  size(1008, 540, 600),
  size(1024, 600, 640),
  size(940, 560, 600),
  size(904, 540, 600),
  size(1280, 740, 800),
  size(1280, 800, 800),
  size(1024, 700, 768),
];

/** Android draws a time field far wider than Chromium on a computer. */
const ANDROID_TIME = () =>
  addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = ":where(input[type='time']) { width: 10em; }";
    document.head.prepend(style);
  });

let browser;
let example;
before(async () => {
  browser = await launch();
  const { page, context } = await openApp(browser);
  example = JSON.parse(await page.evaluate(() => localStorage.getItem('simSale2')));
  await context.close();
  let id = example.nid;
  example.res = generateReservations(DEFAULT_GEN, () => id++);
  example.nid = id;
});
after(async () => {
  await browser.close();
});

async function open({ width, height, screen }, tab = 'plan') {
  const opened = await openApp(browser, {
    viewport: { width, height },
    device: { hasTouch: true, isMobile: true, locale: 'en-US', screen: { width, height: screen } },
    init: [([saved]) => localStorage.setItem('simSale2', saved), [JSON.stringify({ ...example, tab })]],
  });
  await opened.page.evaluate(`(${ANDROID_TIME})(); document.dispatchEvent(new Event('DOMContentLoaded'))`);
  return opened;
}

const name = ({ width, height }) => `${width} x ${height}`;

/** What floats over the section and lies on a table, a chair, a wall, a floor or an arrow. */
const covering = (page) =>
  page.evaluate(() => {
    const section = document.querySelector('[role="tabpanel"]:not([hidden])');
    const floating = [
      ...section.querySelectorAll(
        '.top-row > :not(.sr-only), .dock .tools, .dock .split, .legend, .evening-chart, .evening-side, .panel',
      ),
      document.querySelector('[role="tablist"]'),
    ];
    const drawn = [...section.querySelectorAll('.plan .walls rect, .plan .floor, .plan .table')];
    const rects = drawn.map((e) => e.getBoundingClientRect());
    const arrows = section.querySelector('.plan .entrances');
    const matrix = arrows.getScreenCTM();
    const length = arrows.getTotalLength();
    for (let i = 0; i < 200; i++) {
      const p = arrows.getPointAtLength((length * i) / 199).matrixTransform(matrix);
      rects.push(new DOMRect(p.x, p.y, 0.1, 0.1));
    }
    const found = [];
    for (const f of floating) {
      const a = f.getBoundingClientRect();
      const hit = rects.filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom);
      if (hit.length) found.push(`${f.className || 'tabs'}: ${hit.length}`);
      if (a.left < 0 || a.right > innerWidth || a.bottom > innerHeight) found.push(`${f.className} off screen`);
    }
    return { found, wide: document.querySelector('.shell').classList.contains('wide'), rects: rects.length };
  });

/** Pairs of floating controls that lie on each other. */
const crossing = (page) =>
  page.evaluate(() => {
    const section = document.querySelector('[role="tabpanel"]:not([hidden])');
    const all = [
      ...section.querySelectorAll(
        '.top-row > :not(.sr-only), .dock .tools, .dock .split, .legend, .evening-chart, .evening-side, .panel',
      ),
      document.querySelector('[role="tablist"]'),
    ].map((e) => [e.className || 'tabs', e.getBoundingClientRect()]);
    return all.flatMap(([n, a], i) =>
      all
        .slice(i + 1)
        .filter(([, b]) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
        .map(([m]) => `${n} / ${m}`),
    );
  });

/** Words drawn on two lines, under the elements of a selector. */
const broken = (page, selector) =>
  page.evaluate((selector) => {
    const found = [];
    for (const root of document.querySelectorAll(selector)) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const word of node.data.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          if (range.getClientRects().length > 1) found.push(word[0]);
        }
      }
    }
    return found;
  }, selector);

/** How many lines the text of each element takes. */
const lines = (locator) =>
  locator.evaluateAll((all) =>
    all.map((e) => {
      const range = document.createRange();
      range.selectNodeContents(e);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
    }),
  );

for (const s of SIZES) {
  for (const tab of ['plan', 'evening']) {
    test(`nothing covers the ${tab === 'plan' ? 'plan of Pianta' : 'plan of Serata'} at ${name(s)}`, async () => {
      const { page, context, errors } = await open(s, tab);
      const { found, wide, rects } = await covering(page);
      assert.equal(wide, true, 'tablet view');
      assert.ok(rects > 200);
      assert.deepEqual(found, []);
      assert.deepEqual(await crossing(page), []);
      assert.deepEqual(errors, []);
      await context.close();
    });
  }
}

test('a small tablet says the seats on one line, and the chart stays a strip for a finger', async () => {
  for (const s of SIZES.slice(0, 4)) {
    const { page, context } = await open(s);
    const legend = await page.locator('.legend').boundingBox();
    assert.ok(legend.height <= 48, `${name(s)}: ${legend.height}`);
    assert.match(await page.locator('.legend').textContent(), /coperti.*tavoli/);
    assert.equal(await page.locator('.legend li').count(), 3);
    assert.equal(await page.locator('.legend').evaluate((e) => e.scrollWidth <= e.clientWidth), true, name(s));
    await page.getByRole('tab', { name: 'Serata' }).click();
    const card = await page.locator('.evening-chart').boundingBox();
    assert.ok(card.height <= 100, `${name(s)}: ${card.height}`);
    const slider = await page.getByRole('slider').boundingBox();
    assert.ok(slider.height >= 56 && slider.width >= 180, `${name(s)}: ${slider.width} x ${slider.height}`);
    const before = await page.getByRole('slider').getAttribute('aria-valuenow');
    await page.touchscreen.tap(slider.x + slider.width * 0.8, slider.y + slider.height / 2);
    await page.waitForFunction((v) => document.querySelector('[role="slider"]').ariaValueNow !== v, before);
    const bar = await page.getByRole('tablist').boundingBox();
    assert.ok(bar.height >= 44);
    await context.close();
  }
});

test('phones lying down and narrow windows keep the phone view', async () => {
  for (const s of [size(915, 412, 412), size(932, 430, 430), size(890, 560, 600)]) {
    const { page, context } = await open(s);
    assert.equal(await page.locator('.shell.wide').count(), 0, name(s));
    await context.close();
  }
});

test('no word of Spazi minimi is broken', async () => {
  for (const s of SIZES) {
    const { page, context } = await open(s, 'more');
    await page.locator('.spaces').waitFor();
    assert.deepEqual(await broken(page, '.more-page .space, .more-page .row'), [], name(s));
    await context.close();
  }
});

test('the top of each section keeps to one line on a tablet', async () => {
  for (const s of SIZES) {
    const { page, context } = await open(s, 'bookings');
    const tops = await page
      .locator('.bookings-caps, .bookings-add, .bookings-actions .split')
      .evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().top)));
    assert.equal(new Set(tops).size, 1, `${name(s)}: ${tops}`);
    await page.getByRole('tab', { name: 'Pianta' }).click();
    assert.deepEqual(await lines(page.locator('.evening-state > span:last-child')), [1], name(s));
    await page.locator('[data-table="R1"]').press('Enter');
    await page.locator('.panel').waitFor();
    assert.deepEqual(await crossing(page), [], name(s));
    await context.close();
  }
});
