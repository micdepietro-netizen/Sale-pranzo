// Small tablets: nothing covers the plan, labels stay whole, fields are wide enough to touch.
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
  size(900, 540, 600),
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
    init: [([saved]) => localStorage.setItem('simSale2', saved), [JSON.stringify({ ...example, section: tab })]],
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
    // Two keys of 42, one above the other.
    assert.ok(card.height <= 106, `${name(s)}: ${card.height}`);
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

/** The space between the parts of the one-line legend, and whether the modules are said. */
const spacing = (page) =>
  page.locator('.legend').evaluate((e) => {
    const box = (node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect();
    };
    const seats = box(e.querySelector('p b'));
    const figures = e.querySelector('p span');
    const tables = box(figures.firstChild);
    const modules = figures.querySelector('i').getBoundingClientRect();
    // Modules that found no room are on a second line, which is cut away.
    const said = modules.width > 0 && modules.top < figures.getBoundingClientRect().bottom - 1;
    const dot = e.querySelector('li').getBoundingClientRect();
    return {
      seats: tables.left - seats.right,
      dots: dot.left - (said ? modules.right : tables.right),
      oneLine: Math.abs((dot.top + dot.bottom) / 2 - (seats.top + seats.bottom) / 2) < 6,
      said,
      whole: !said || modules.right <= figures.getBoundingClientRect().right + 0.5,
    };
  });

test('the one-line legend leaves room between its figures, and drops the modules for it', async () => {
  const said = new Set();
  for (const s of SIZES.slice(0, 4)) {
    const { page, context } = await open(s);
    for (const width of [null, 320]) {
      if (width) await page.locator('.legend').evaluate((e, w) => (e.style.width = `${w}px`), width);
      const at = `${name(s)} ${width ?? ''}`;
      const found = await spacing(page);
      assert.ok(found.oneLine, `${at}: ${JSON.stringify(found)}`);
      assert.ok(found.seats >= 8 && found.seats <= 12.5, `${at}: ${JSON.stringify(found)}`);
      assert.ok(found.dots >= 8, `${at}: ${JSON.stringify(found)}`);
      assert.ok(found.whole, at);
      said.add(found.said);
    }
    await context.close();
  }
  assert.ok(said.has(false), 'the modules give up their room');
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

const TIMES = ['Apertura', 'Ultimo ingresso', 'Chiusura', 'Riassetto del tavolo', 'Attesa massima'];

for (const s of SIZES) {
  test(`the times of Riepilogo and of a group stay on one line at ${name(s)}`, async () => {
    const { page, context } = await open(s, 'evening');
    await page.getByRole('radio', { name: 'Riepilogo' }).click();
    const last = page.getByLabel('Ultimo ingresso');
    await last.fill('22:30');
    const labels = page.locator('.summary-card label .summary-label');
    assert.deepEqual(
      await lines(labels),
      TIMES.map(() => 1),
    );
    const check = async () => {
      for (const [label, field] of [
        ['Ultimo ingresso', last],
        ['Ora di arrivo', page.getByLabel('Ora di arrivo')],
      ]) {
        if (!(await field.count())) continue;
        const fit = await field.evaluate((e) => {
          const card = e.closest('li, label').getBoundingClientRect();
          const box = e.getBoundingClientRect();
          return { cut: e.scrollWidth > e.clientWidth, inside: box.right <= card.right && box.left >= card.left };
        });
        assert.deepEqual(fit, { cut: false, inside: true }, label);
      }
    };
    await check();
    for (const label of ['Riassetto del tavolo, minuti', 'Attesa massima, minuti']) {
      const box = await page.getByLabel(label).boundingBox();
      const pill = await page.getByLabel(label).locator('..').boundingBox();
      assert.ok(box.width >= 44 && box.height >= 44, `${label}: ${box.width}`);
      assert.ok(Math.abs(box.width - pill.width) < 1, `${label}: ${box.width} in ${pill.width}`);
    }
    await page.getByRole('tab', { name: 'Prenotazioni' }).click();
    await page.locator('.booking-row').first().click();
    const arrival = page.getByText('Ora di arrivo');
    assert.deepEqual(await lines(arrival), [1]);
    await page.getByLabel('Ora di arrivo').fill('22:30');
    await check();
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    assert.deepEqual(await lines(arrival), [1]);
    await check();
    await page.getByRole('tab', { name: 'Serata' }).click();
    await page.getByRole('radio', { name: 'Riepilogo' }).click();
    assert.deepEqual(await broken(page, '.summary-card label'), []);
    // A label longer than the card takes two lines, between its words.
    assert.deepEqual(await lines(labels.filter({ hasText: 'Ultimo ingresso' })), [1]);
    await check();
    await context.close();
  });
}

test('the top of each section keeps to one line on a tablet', async () => {
  for (const s of SIZES) {
    const { page, context } = await open(s, 'bookings');
    const tops = await page
      .locator('.bookings-caps, .bookings-add, .bookings-actions .split')
      .evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().top)));
    assert.equal(new Set(tops).size, 1, `${name(s)}: ${tops}`);
    const title = page.getByRole('heading', { name: 'Prenotazioni', exact: true });
    assert.equal(await title.evaluate((e) => getComputedStyle(e).fontSize), '30px', name(s));
    const [words, caps] = await page
      .locator('.bookings-title h1, .bookings-caps')
      .evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON()));
    assert.ok(words.right <= caps.left && caps.top < words.bottom, `${name(s)}: the title is beside the controls`);
    await page.getByRole('tab', { name: 'Pianta' }).click();
    assert.deepEqual(await lines(page.locator('#section-plan .evening-name b')), [1], name(s));
    await page.locator('[data-table="R1"]').press('Enter');
    await page.locator('.panel').waitFor();
    assert.deepEqual(await crossing(page), [], name(s));
    await page.getByRole('tab', { name: 'Serata' }).click();
    await page.getByRole('radio', { name: 'Riepilogo' }).click();
    const rows = await page
      .locator('.summary-card label')
      .evaluateAll((all) => all.map((e) => e.getBoundingClientRect().height));
    assert.ok(Math.max(...rows) < 60, `${name(s)}: ${rows}`);
    await context.close();
  }
});

test('the list of reservations fades under the title, on every screen', async () => {
  for (const s of [size(412, 892, 892), size(1280, 800, 800)]) {
    const { page, context } = await open(s, 'bookings');
    const mask = await page.locator('.bookings-list').evaluate((e) => getComputedStyle(e).maskImage);
    assert.match(mask, /^linear-gradient\((rgba\(0, 0, 0, 0\)|transparent)/, mask);
    await context.close();
  }
});

/**
 * What a time field needs in the Android app: the time and, as the pictures of
 * the trial show, 5px before it and 24px for the arrow.
 */
const timeFields = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('input[type="time"]')]
      .filter((input) => input.getClientRects().length)
      .map((input) => {
        const probe = document.createElement('span');
        probe.textContent = '10:30 PM';
        const { font, letterSpacing, fontFeatureSettings } = getComputedStyle(input);
        probe.style.cssText = 'position:absolute;white-space:nowrap';
        Object.assign(probe.style, { font, letterSpacing, fontFeatureSettings });
        document.body.append(probe);
        const short = Math.ceil(probe.getBoundingClientRect().width) + 29 - input.getBoundingClientRect().width;
        probe.remove();
        const row = input.closest('label');
        const name = row.querySelector('.stepper-name, .summary-label');
        const words = document.createRange();
        words.selectNodeContents(name);
        const lines = new Set([...words.getClientRects()].map((r) => Math.round(r.top))).size;
        const a = name.getBoundingClientRect();
        const b = input.getBoundingClientRect();
        const card = row.parentElement.getBoundingClientRect();
        return {
          field: name.textContent,
          cut: short > 0 ? Math.ceil(short) : 0,
          lines,
          beside: b.top < a.bottom && a.top < b.bottom && a.right <= b.left,
          outside: b.right > card.right,
        };
      }),
  );

test('time fields hold "10:30 PM" whole, beside a label on one line', async () => {
  const whole = (field) => ({ field, cut: 0, lines: 1, beside: true, outside: false });
  const phones = [size(412, 892, 892), size(360, 740, 740)];
  for (const s of [...phones, ...SIZES]) {
    const evening = await open(s, 'evening');
    await evening.page.getByRole('radio', { name: 'Riepilogo' }).click();
    assert.deepEqual(await timeFields(evening.page), ['Apertura', 'Ultimo ingresso', 'Chiusura'].map(whole), name(s));
    await evening.context.close();
    const bookings = await open(s, 'bookings');
    await bookings.page.locator('.booking-row').first().click();
    assert.deepEqual(await timeFields(bookings.page), [whole('Ora di arrivo')], name(s));
    await bookings.context.close();
  }
});
