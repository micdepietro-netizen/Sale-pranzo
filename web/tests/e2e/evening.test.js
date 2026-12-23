// Serata: the evening at a chosen time, table by table, and its numbers.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { generateReservations } from '../../src/reservations/generate.js';
import { DEFAULT_GEN } from '../../src/state/defaults.js';
import browserHelpers from '../browser.cjs';

const { launch, openApp } = browserHelpers;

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
  example.tab = 'evening';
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
  assert.ok(await section.getByText('54 seduti, 19 in attesa').isVisible());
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
  assert.notDeepEqual(await color('Fontana'), await color('Santoro'));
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
  assert.match(await line('Gruppi serviti'), /29 su 30/);
  assert.match(await line('Persone servite'), /118/);
  assert.match(await line('Gruppo perso'), /Ricci alle 21:30, attesa oltre 20 min\s+13 persone/);
  assert.match(await line('Attesa media'), /2 min/);
  assert.match(await line('Picco'), /alle 22:05\s+81 persone/);
  assert.match(await line('Persone per posto'), /0,93/);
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
    assert.equal(await page.evaluate((k) => JSON.parse(localStorage.getItem('simSale2')).sim[k], key), value);
  }
  assert.doesNotMatch(await line('Gruppi serviti'), /29 su 30/);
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
  assert.deepEqual((await row('21:30')).split(/\s+/), ['21:30', '100%', '63%', '100%', '58', '19']);
  assert.deepEqual((await row('00:30')).split(/\s+/), ['00:30', '0%', '0%', '14%', '7', '0']);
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
  assert.ok(await section.getByText('29 su 30').isVisible());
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
