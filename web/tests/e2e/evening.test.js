// Serata: the evening at a chosen time, table by table, and its numbers.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { generateReservations } from '../../src/reservations/generate.js';
import { DEFAULT_GEN } from '../../src/state/defaults.js';
import browserHelpers from '../browser.cjs';

const { fingers, launch, openApp } = browserHelpers;

const PHONE = { viewport: { width: 412, height: 892 }, device: { hasTouch: true, isMobile: true } };
const SMALL = { viewport: { width: 360, height: 740 }, device: { hasTouch: true, isMobile: true } };
const TABLET = { viewport: { width: 1280, height: 800 }, device: { hasTouch: true, isMobile: true } };

let browser;
/** The plan of the first opening, with the random example as reservations. */
let example;
before(async () => {
  browser = await launch();
  const { page, context } = await openApp(browser);
  example = JSON.parse(await page.evaluate(() => localStorage.getItem('simSale2')));
  await context.close();
  let id = example.nid;
  example.res = generateReservations(DEFAULT_GEN, () => id++);
  example.nid = id;
  example.tables.forEach((t) => (t.p = null));
  example.section = 'evening';
  // The numbers below are those of 10 minutes between two groups, not the 20 of
  // a new evening.
  example.sim = { ...example.sim, reset: 10, reset20: true };
});
after(async () => {
  await browser.close();
});

async function openEvening({ state = example, init, ...options } = PHONE) {
  const opened = await openApp(browser, {
    ...options,
    init: [
      ([saved, extra]) => {
        localStorage.setItem('simSale2', saved);
        if (extra) (0, eval)(extra);
      },
      [JSON.stringify(state), init],
    ],
  });
  return { ...opened, section: opened.page.getByRole('tabpanel', { name: 'Serata' }) };
}

const chart = (page) => page.getByRole('slider', { name: 'Ora della serata' });
const time = (page) => chart(page).getAttribute('aria-valuetext');
/** Waits for the chart to say that time. */
const waitTime = (page, value) =>
  page.waitForFunction((v) => document.querySelector('[role="slider"]').getAttribute('aria-valuetext') === v, value);

async function goTo(page, value) {
  const minutes = (t) => {
    const [h, m] = t.split(':').map(Number);
    return (h < 12 ? h + 24 : h) * 60 + m;
  };
  await chart(page).focus();
  await page.keyboard.press('Home');
  for (let t = minutes('19:30'); t < minutes(value); t += 5) await page.keyboard.press('ArrowRight');
  await waitTime(page, value);
}

const view = (section, name) => section.getByRole('radio', { name, exact: true }).click();
const table = (section, id) => section.locator(`[data-table="${id}"]`);
const noScroll = (page) => page.evaluate(() => document.scrollingElement.scrollHeight <= innerHeight);

test('at 21:35 the plan shows who sits, what is being reset and the totals', async () => {
  const { page, context, errors, section } = await openEvening();
  await goTo(page, '21:35');
  assert.ok(await section.getByText('45 seduti, 28 in attesa').isVisible());
  assert.equal(await section.locator('[data-table]').count(), 17);
  assert.equal(await table(section, 'Q1').getAttribute('aria-label'), 'Q1, Santoro, 12 persone');
  assert.ok(await table(section, 'Q1').getByText('Santoro').isVisible());
  assert.equal(await table(section, 'R1').getAttribute('aria-label'), 'R1, riassetto');
  assert.ok(await table(section, 'R1').getByText('riassetto').isVisible());
  // Not editable: nothing to press, and a touch changes nothing.
  assert.equal(await table(section, 'Q1').getAttribute('role'), 'img');
  await table(section, 'Q1').click();
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.ok(await noScroll(page));
  assert.deepEqual(errors, []);
  await context.close();
});

test('a free table keeps its name, and moving the time redraws only what changes', async () => {
  const { page, context, section } = await openEvening();
  await goTo(page, '19:30');
  assert.match(await table(section, 'Q3').getAttribute('aria-label'), /^Q3, \d+ posti, libero$/);
  await goTo(page, '21:35');
  await page.evaluate(() => {
    window.redrawn = new Set();
    for (const t of document.querySelectorAll('[role="tabpanel"]:not([hidden]) [data-table]')) {
      new MutationObserver(() => window.redrawn.add(t.dataset.table)).observe(t, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      });
    }
  });
  await chart(page).focus();
  await page.keyboard.press('ArrowRight');
  await waitTime(page, '21:40');
  const redrawn = await page.evaluate(() => [...window.redrawn]);
  assert.ok(redrawn.length < 8, redrawn.join());
  assert.ok(!redrawn.includes('Q1'));
  await context.close();
});

test('the chart is dragged and touched, at steps of 5 minutes', async () => {
  const { page, context, errors, section } = await openEvening({ ...PHONE, device: {} });
  assert.equal(await time(page), '20:30');
  const plan = section.getByRole('group', { name: 'Pianta delle tre sale con i tavoli' });
  const transform = () => plan.locator('> g').getAttribute('style');
  const before = await transform();
  const box = await chart(page).boundingBox();
  assert.ok(box.height >= 44);
  const y = box.y + box.height - 20;
  await page.mouse.move(box.x + 8, y);
  await page.mouse.down();
  await waitTime(page, '19:30');
  await page.mouse.move(box.x + box.width / 2, y, { steps: 8 });
  await page.mouse.move(box.x + box.width + 40, y, { steps: 8 });
  await page.mouse.up();
  const end = await chart(page).getAttribute('aria-valuemax');
  await page.waitForFunction(
    (max) => document.querySelector('[role="slider"]').getAttribute('aria-valuenow') === max,
    end,
  );
  await page.mouse.click(box.x + box.width / 2, y);
  await page.waitForFunction(() => {
    const now = +document.querySelector('[role="slider"]').getAttribute('aria-valuenow');
    return now % 5 === 0 && now > 1260 && now < 1380;
  });
  assert.equal(await transform(), before);
  await page.keyboard.press('ArrowLeft');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a finger on the chart changes the time', async () => {
  const { page, context } = await openEvening();
  const box = await chart(page).boundingBox();
  await page.touchscreen.tap(box.x + 8, box.y + box.height - 20);
  await waitTime(page, '19:30');
  const session = await context.newCDPSession(page);
  const touch = (type, x) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y: box.y + box.height - 20 }],
    });
  await touch('touchStart', box.x + 8);
  for (let i = 1; i <= 8; i++) await touch('touchMove', box.x + (box.width * i) / 10);
  await touch('touchEnd');
  await page.waitForFunction(() => +document.querySelector('[role="slider"]').getAttribute('aria-valuenow') > 1350);
  await context.close();
});

test('play walks through the evening, pauses and stops at the end', async () => {
  const { page, context, errors, section } = await openEvening();
  await section.getByRole('button', { name: 'Avvia animazione' }).click();
  await waitTime(page, '20:40');
  await section.getByRole('button', { name: 'Pausa' }).click();
  const paused = await time(page);
  await page.waitForTimeout(500);
  assert.equal(await time(page), paused);
  // Close to the end.
  await chart(page).focus();
  await page.keyboard.press('End');
  const end = await time(page);
  await page.keyboard.press('ArrowLeft');
  await section.getByRole('button', { name: 'Avvia animazione' }).click();
  await waitTime(page, end);
  await section.getByRole('button', { name: 'Avvia animazione' }).waitFor();
  // From the end it starts again from the opening.
  await section.getByRole('button', { name: 'Avvia animazione' }).click();
  await waitTime(page, '19:40');
  // Another section stops it.
  await page.getByRole('tab', { name: 'Pianta' }).click();
  await page.waitForTimeout(600);
  await page.getByRole('tab', { name: 'Serata' }).click();
  const left = await time(page);
  await page.waitForTimeout(500);
  assert.equal(await time(page), left);
  // So does a hidden page.
  await section.getByRole('button', { name: 'Avvia animazione' }).click();
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await section.getByRole('button', { name: 'Avvia animazione' }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('play is slower with reduced motion', async () => {
  const { page, context, section } = await openEvening({ ...PHONE, device: { reducedMotion: 'reduce' } });
  await section.getByRole('button', { name: 'Avvia animazione' }).click();
  await page.waitForTimeout(1000);
  assert.equal(await time(page), '20:35');
  await context.close();
});

test('Tavoli has a row for each table, in full color who is seated', async () => {
  const { page, context, errors, section } = await openEvening();
  await goTo(page, '21:35');
  await view(section, 'Tavoli');
  const rows = section.getByRole('list', { name: 'Tavoli nel tempo' }).getByRole('listitem');
  assert.equal(await rows.count(), 17);
  assert.match(await rows.first().innerText(), /^S1/);
  const color = (name) =>
    section
      .getByTitle(new RegExp('^' + name + ' '))
      .evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
  assert.deepEqual(await color('Santoro'), ['rgb(0, 122, 92)', 'rgb(255, 255, 255)']);
  assert.notDeepEqual(await color('Esposito'), await color('Santoro'));
  assert.ok(await chart(page).isVisible());
  assert.ok(await noScroll(page));
  assert.deepEqual(errors, []);
  await context.close();
});

test('Riepilogo has the numbers, and writes hours and times', async () => {
  const { page, context, errors, section } = await openEvening();
  await view(section, 'Riepilogo');
  assert.ok(await section.getByText('30 gruppi, 131 persone').isVisible());
  const line = (label) => section.getByRole('listitem').filter({ hasText: label }).innerText();
  assert.match(await line('Gruppi serviti'), /27 su 30/);
  assert.match(await line('Persone servite'), /107/);
  assert.match(await line('Gruppi persi'), /Ricci alle 21:30, attesa oltre 20 min[\s\S]+24 persone/);
  assert.match(await line('Attesa media'), /4 min/);
  assert.match(await line('Picco'), /alle 22:00\s+70 persone/);
  assert.match(await line('Persone per posto'), /0,84/);
  assert.equal(await chart(page).isVisible(), false);
  const fields = [
    ['Apertura', 'open', '19:00'],
    ['Ultimo ingresso', 'last', '22:00'],
    ['Chiusura', 'close', '23:45'],
    ['Riassetto del tavolo', 'reset', '15'],
    ['Attesa massima', 'wait', '0'],
  ];
  for (const [label, key, value] of fields) {
    const field = section.getByLabel(label);
    assert.ok((await field.boundingBox()).height >= 44, label);
    await field.fill(value);
    await field.blur();
    // The time between two groups is saved as a number.
    const written = key === 'reset' ? Number(value) : value;
    assert.equal(await page.evaluate((k) => JSON.parse(localStorage.getItem('simSale2')).sim[k], key), written);
  }
  assert.doesNotMatch(await line('Gruppi serviti'), /27 su 30/);
  // An emptied field keeps what it had.
  await section.getByLabel('Apertura').fill('');
  await section.getByLabel('Apertura').blur();
  assert.equal(await section.getByLabel('Apertura').inputValue(), '19:00');
  assert.deepEqual(errors, []);
  await context.close();
});

test('the table every 30 minutes opens as a page, and back closes it first', async () => {
  const { page, context, errors, section } = await openEvening(SMALL);
  await view(section, 'Riepilogo');
  await section.getByRole('button', { name: 'Tabella ogni 30 minuti' }).click();
  const shown = section.getByRole('table', { name: 'Tabella ogni 30 minuti' });
  const row = (hour) => shown.getByRole('row').filter({ hasText: hour }).innerText();
  assert.deepEqual((await row('19:30')).split(/\s+/), ['19:30', '100%', '75%', '0%', '26', '0']);
  assert.deepEqual((await row('21:30')).split(/\s+/), ['21:30', '50%', '50%', '100%', '49', '28']);
  assert.deepEqual((await row('00:30')).split(/\s+/), ['00:30', '0%', '0%', '14%', '8', '0']);
  const box = await shown.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 360, `${box.x} ${box.width}`);
  const cut = await shown.evaluate((t) =>
    [...t.querySelectorAll('th, td')].filter((c) => c.scrollWidth > c.clientWidth).map((c) => c.textContent),
  );
  assert.deepEqual(cut, []);
  assert.equal(await page.evaluate(() => window.appBack()), true);
  await shown.waitFor({ state: 'hidden' });
  assert.ok(await section.getByText('Gruppi serviti').isVisible());
  await section.getByRole('button', { name: 'Tabella ogni 30 minuti' }).click();
  await section.getByRole('button', { name: 'Indietro' }).click();
  await shown.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => window.appBack()), true);
  assert.equal(await page.getByRole('tab', { name: 'Pianta' }).getAttribute('aria-selected'), 'true');
  assert.deepEqual(errors, []);
  await context.close();
});

test('on a tablet plan, chart and Tavoli are together, clear of the entrance arrows', async () => {
  const { page, context, errors, section } = await openEvening(TABLET);
  await goTo(page, '21:35');
  assert.equal(await section.getByRole('radio', { name: 'Pianta' }).count(), 0);
  assert.equal(await section.locator('[data-table]').count(), 17);
  const rows = section.getByRole('list', { name: 'Tavoli nel tempo' }).getByRole('listitem');
  assert.equal(await rows.count(), 17);
  const last = await rows.last().boundingBox();
  assert.ok(last.y + last.height <= 800, `${last.y}`);
  const card = await section.getByRole('group', { name: 'Persone sedute' }).boundingBox();
  // The arrows of the three entrances are one path.
  const arrows = await section.locator('.entrances').evaluate((path) => {
    const matrix = path.getScreenCTM();
    const length = path.getTotalLength();
    return Array.from({ length: 200 }, (_, i) => {
      const p = path.getPointAtLength((length * i) / 199).matrixTransform(matrix);
      return [p.x, p.y];
    });
  });
  for (const [x, y] of arrows) {
    assert.ok(x < card.x || x > card.x + card.width || y < card.y || y > card.y + card.height, `${x} ${y}`);
  }
  await view(section, 'Riepilogo');
  assert.ok(await section.getByText('27 su 30').isVisible());
  assert.ok(await chart(page).isVisible());
  assert.ok(await noScroll(page));
  assert.deepEqual(errors, []);
  await context.close();
});

test('with no reservations Serata says so and leads to Prenotazioni', async () => {
  const { page, context, errors, section } = await openEvening({ ...PHONE, state: { ...example, res: [] } });
  assert.ok(await section.getByText('Nessuna prenotazione').isVisible());
  assert.equal(await chart(page).count(), 0);
  await section.getByRole('button', { name: 'Vai a Prenotazioni' }).click();
  assert.equal(await page.getByRole('tab', { name: 'Prenotazioni' }).getAttribute('aria-selected'), 'true');
  assert.deepEqual(errors, []);
  await context.close();
});

/** The random example with long names, and every third group staying 15 minutes. */
const longNames = () => ({
  ...example,
  res: example.res.map((r, i) => ({
    ...r,
    n: 'Associazione Culturale Amici del Borgo'.padEnd(40, 'x'),
    ...(i % 3 === 0 && { d: 15 }),
  })),
});

test('a long name never covers the people of a bar', async () => {
  const { context, section } = await openEvening({ ...SMALL, state: longNames() });
  await view(section, 'Tavoli');
  const bars = await section.locator('.times .bar').evaluateAll((all) =>
    all.map((bar) => {
      const count = bar.querySelector('b');
      const name = bar.querySelector('.who');
      const [b, c, n] = [bar, count, name].map((e) => e.getBoundingClientRect());
      const size = parseFloat(getComputedStyle(name).fontSize);
      return {
        bar: b.width,
        whole: count.scrollWidth <= Math.ceil(c.width) && c.right <= b.right + 0.5,
        fits: c.width >= count.scrollWidth - 1,
        over: n.width > 0 && n.left < c.right,
        room: n.width / size,
        seen: getComputedStyle(name.firstElementChild).opacity !== '0',
        dots: getComputedStyle(name.firstElementChild).textOverflow,
      };
    }),
  );
  assert.ok(
    bars.some((b) => b.bar < 40),
    'a short stay',
  );
  assert.ok(bars.some((b) => b.seen));
  for (const b of bars) {
    assert.ok(b.fits && (b.whole || b.bar < 16), JSON.stringify(b));
    assert.ok(!b.over, JSON.stringify(b));
    assert.equal(b.seen, b.room >= 2.75, JSON.stringify(b));
    assert.equal(b.dots, 'ellipsis');
  }
  await context.close();
});

test('a group without a name is Senza nome, also on the plan of Pianta', async () => {
  const state = { ...example, res: example.res.map((r) => (r.n === 'Santoro' ? { ...r, n: ' ' } : r)) };
  const { page, context, section } = await openEvening({ ...PHONE, state });
  await goTo(page, '21:35');
  assert.equal(await table(section, 'Q1').getAttribute('aria-label'), 'Q1, Senza nome, 12 persone');
  await view(section, 'Tavoli');
  assert.match(await section.getByTitle(/^Senza nome · 12 persone/).innerText(), /^12\s*Senza nome/);
  await context.close();
});

test('the half hour table takes the focus, and gives it back where Riepilogo was', async () => {
  for (const [options, scroller] of [
    [SMALL, '.evening-scroll'],
    [{ ...TABLET, viewport: { width: 1280, height: 600 } }, '.evening-side-body'],
  ]) {
    const { page, context, section } = await openEvening(options);
    await view(section, 'Riepilogo');
    const open = section.getByRole('button', { name: 'Tabella ogni 30 minuti' });
    const top = () => section.locator(scroller).evaluate((e) => e.scrollTop);
    const focused = (locator) => locator.evaluate((e) => e === document.activeElement);
    for (const close of [
      () => section.getByRole('button', { name: 'Indietro' }).click(),
      () => page.evaluate(() => window.appBack()),
    ]) {
      await open.scrollIntoViewIfNeeded();
      const before = await top();
      assert.ok(before > 0);
      await open.click();
      assert.ok(await focused(section.getByRole('button', { name: 'Indietro' })));
      await close();
      await open.waitFor();
      assert.ok(await focused(open));
      assert.equal(await top(), before);
    }
    await context.close();
  }
});

test('holding the handle of the chart pauses play until it is let go', async () => {
  const { page, context, section } = await openEvening({ ...PHONE, device: {} });
  const box = await chart(page).boundingBox();
  const hold = async () => {
    await page.mouse.move(box.x + box.width / 3, box.y + box.height - 20);
    await page.mouse.down();
    await page.waitForTimeout(100);
    const held = await time(page);
    await page.waitForTimeout(700);
    assert.equal(await time(page), held);
    await page.mouse.up();
    return held;
  };
  await section.getByRole('button', { name: 'Avvia animazione' }).click();
  const held = await hold();
  await page.waitForFunction((v) => document.querySelector('[role="slider"]').getAttribute('aria-valuetext') > v, held);
  await section.getByRole('button', { name: 'Pausa' }).click();
  const still = await hold();
  await page.waitForTimeout(500);
  assert.equal(await time(page), still);
  await context.close();
});

const boxes = (locator) => locator.evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON()));
const apart = (a, b) =>
  a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5;

test('at 200% text on a phone nothing at the top or in the legend is covered', async () => {
  for (const options of [PHONE, SMALL]) {
    const { page, context, section } = await openEvening(options);
    await goTo(page, '21:35');
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    const [capsule] = await boxes(section.locator('.evening-capsule span'));
    const [views] = await boxes(section.locator('.evening-views'));
    assert.ok(apart(capsule, views), JSON.stringify({ capsule, views }));
    const legend = await boxes(section.locator('.time-legend li'));
    const [card] = await boxes(section.locator('.evening-chart'));
    legend.forEach((a, i) => {
      assert.ok(a.left >= card.left && a.right <= card.right && a.top >= card.top, JSON.stringify(a));
      for (const b of legend.slice(i + 1)) assert.ok(apart(a, b), JSON.stringify([a, b]));
    });
    const [slider] = await boxes(chart(page));
    assert.ok(slider.height >= 44 && slider.bottom <= card.bottom);
    const words = await section
      .locator('.evening-views button')
      .evaluateAll((all) => all.filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent));
    assert.deepEqual(words, []);
    await view(section, 'Tavoli');
    const axis = await boxes(section.locator('.times-axis > *'));
    axis.sort((a, b) => a.left - b.left);
    axis.slice(1).forEach((a, i) => assert.ok(apart(axis[i], a), JSON.stringify([axis[i], a])));
    const [list] = await boxes(section.locator('.evening-scroll'));
    assert.ok(list.top >= views.bottom - 0.5 && list.bottom <= card.top + 0.5, JSON.stringify([list, views, card]));
    await context.close();
  }
});

test('on a small phone the plan starts below the view switch', async () => {
  const { context, section } = await openEvening(SMALL);
  const [views] = await boxes(section.locator('.evening-views'));
  const rooms = await boxes(section.locator('[data-table^="R"]'));
  for (const r of rooms) assert.ok(r.top >= views.bottom, `${r.top} ${views.bottom}`);
  const scale = await section
    .locator('.plan > g')
    .first()
    .evaluate((g) => g.getScreenCTM().a);
  assert.ok(scale >= 0.28 - 1e-6 && scale <= 0.3, `${scale}`);
  await context.close();
});

test('the pills are as wide as their content, and the tablet legend starts at the left', async () => {
  const { context, section } = await openEvening(TABLET);
  await view(section, 'Riepilogo');
  for (const name of ['Riassetto del tavolo, minuti', 'Attesa massima, minuti']) {
    const [input] = await boxes(section.getByLabel(name));
    const [pill] = await boxes(section.getByLabel(name).locator('..'));
    assert.ok(pill.width < 100 && Math.abs(input.width - pill.width) < 1, `${input.width} in ${pill.width}`);
  }
  const [first] = await boxes(section.locator('.time-legend li'));
  const [legend] = await boxes(section.locator('.time-legend'));
  assert.ok(first.left - legend.left < 1);
  await context.close();
});

test('a free table of one module shows its seats under its name, as on Pianta', async () => {
  const { page, context, section } = await openEvening(TABLET);
  await chart(page).focus();
  await page.keyboard.press('End');
  const single = await section
    .locator('[data-table]')
    .evaluateAll((all) => all.map((t) => ({ id: t.dataset.table, label: t.getAttribute('aria-label') })));
  const lines = (id) =>
    table(section, id)
      .locator('text')
      .evaluateAll((all) =>
        all.map((t) => [t.textContent.trim(), parseFloat(getComputedStyle(t).fontSize) * t.getScreenCTM().a]),
      );
  let found = 0;
  for (const { id, label } of single) {
    if (!label.endsWith(', 4 posti, libero')) continue;
    const drawn = await lines(id);
    if (drawn[0][0] !== id) continue;
    assert.equal(drawn.length, 2);
    assert.equal(drawn[1][0], '4');
    assert.ok(drawn[1][1] === 0 || drawn[1][1] >= 9, `${drawn[1][1]}`);
    found++;
  }
  assert.ok(found > 0);
  await goTo(page, '21:35');
  assert.equal(await table(section, 'R7').getAttribute('aria-label'), 'R7, riassetto');
  assert.deepEqual(
    (await lines('R7')).map(([text]) => text),
    ['R7'],
  );
  await context.close();
});

test('a group after midnight is at the end of the evening, with its own time', async () => {
  const state = {
    ...example,
    sim: { ...example.sim, last: '01:00' },
    res: [
      { ...example.res[0], n: 'Primi', t: '20:00', p: 2, d: 90 },
      { ...example.res[1], n: 'Notte', t: '00:30', p: 2, d: 60 },
      { ...example.res[2], n: 'Tardi', t: '01:30', p: 2, d: 60 },
    ],
  };
  const { page, context, errors, section } = await openEvening({ ...PHONE, state });
  await chart(page).focus();
  await page.keyboard.press('End');
  await waitTime(page, '01:30');
  await view(section, 'Tavoli');
  const bar = section.getByTitle('Notte · 2 persone, dalle 00:30 alle 01:30');
  const first = section.getByTitle(/^Primi /);
  assert.ok((await bar.boundingBox()).x > (await first.boundingBox()).x);
  // From 19:30 to 01:30 it starts after five sixths.
  assert.ok(Math.abs(parseFloat(await bar.evaluate((e) => e.style.left)) - 83.33) < 0.1);
  await view(section, 'Riepilogo');
  assert.ok(await section.getByText('2 su 3').isVisible());
  assert.ok(await section.getByText("Tardi alle 01:30, oltre l'ultimo ingresso").isVisible());
  assert.doesNotMatch(await section.innerText(), /\b2[4-9]:\d\d\b/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('pan, pinch and double tap on Serata leave the view of Pianta alone', async () => {
  const { page, context, errors, section } = await openEvening({ state: { ...example, section: 'plan' } });
  const pianta = () => page.locator('.plan-section .plan > g').getAttribute('style');
  const before = await pianta();
  await page.getByRole('tab', { name: 'Serata', exact: true }).click();
  const serata = () => section.locator('.plan > g').getAttribute('style');
  const first = await serata();
  const touch = await fingers(page);
  const box = await section.locator('svg.plan').boundingBox();
  const at = { x: box.x + 60, y: box.y + box.height / 2 };
  await touch.drag(at, { x: at.x + 80, y: at.y });
  const panned = await serata();
  assert.notEqual(panned, first);
  const other = { x: at.x + 100, y: at.y, id: 2 };
  await touch.start({ ...at, id: 1 });
  await touch.start({ ...at, id: 1 }, other);
  await touch.move({ ...at, id: 1 }, { ...other, x: other.x + 60 });
  await touch.end();
  assert.notEqual(await serata(), panned);
  await touch.tap(at);
  await touch.tap(at);
  assert.equal(await serata(), first);
  await page.getByRole('tab', { name: 'Pianta', exact: true }).click();
  assert.equal(await pianta(), before);
  assert.deepEqual(errors, []);
  await context.close();
});
