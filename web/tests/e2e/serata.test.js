// Serata of a timed evening: the moves, "Fatto", one move on the plan, and the
// views that show the real plan.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import { table } from '../../test/helpers.js';
import { faint } from './a11y.kit.mjs';
import liveHelpers from './live.cjs';
import timedHelpers from './timed.cjs';
import { moving } from './serata.kit.mjs';

const { launch, openApp } = browserHelpers;
const { row, openList, mark } = liveHelpers;
const { dragTo } = timedHelpers;

const PHONE = { viewport: { width: 412, height: 892 }, device: { hasTouch: true, isMobile: true } };
const TABLET = { viewport: { width: 1280, height: 800 }, device: { hasTouch: true, isMobile: true } };
/** The screen has the system bars too. */
const SMALL_TABLET = {
  viewport: { width: 940, height: 560 },
  device: { ...TABLET.device, screen: { width: 940, height: 600 } },
};

let browser;
let example;
before(async () => {
  browser = await launch();
  const { page, context } = await openApp(browser);
  example = JSON.parse(await page.evaluate(() => localStorage.getItem('simSale2')));
  await context.close();
});
after(async () => {
  await browser.close();
});

async function open(state = moving(example), options = PHONE) {
  const opened = await openApp(browser, {
    ...options,
    init: [(saved) => localStorage.setItem('simSale2', saved), JSON.stringify(state)],
    routes: (page) => page.clock.setFixedTime(new Date('2026-12-24T21:10:00+01:00')),
  });
  return { ...opened, section: opened.page.getByRole('tabpanel', { name: 'Serata' }) };
}

const view = (section, name) => section.getByRole('radio', { name, exact: true }).click();
const list = (section) => section.getByRole('list', { name: 'Spostamenti' }).getByRole('listitem');
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
const capsule = (section) => section.locator('.evening-capsule').innerText();

test('the list has the preparation and the moves in order, the next one in evidence', async () => {
  const { context, errors, section } = await open();
  await view(section, 'Spostamenti');
  const lines = await list(section).allInnerTexts();
  assert.equal(lines.length, 3);
  assert.match(lines[0], /fatto\s+Sala preparata\s+Prima dell’apertura, 19:30/);
  assert.match(lines[1], /21:40\s+tra 30 min\s+Unisci .* per Rossi\s+8 persone alle 21:45\s+1 tavolo da spostare/);
  assert.match(lines[1], /ATTENZIONE: R2 risulta occupato da Colombo/);
  assert.match(lines[2], /22:05\s+Unisci .* per Marchetti/);
  assert.match(await list(section).nth(1).getAttribute('class'), /next/);
  assert.match(await capsule(section), /21:10\s+2 spostamenti da fare/);
  assert.equal(await section.getByRole('slider').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Fatto writes the move and the departure, in one step, and is taken back', async () => {
  const { page, context, errors, section } = await open();
  await view(section, 'Spostamenti');
  await section.getByRole('button', { name: /^Fatto: .* per Rossi/ }).click();
  let state = await saved(page);
  assert.equal(state.tables[2].done, true);
  assert.equal(state.res[2].left, 1270);
  assert.match(await list(section).nth(1).innerText(), /fatto/);
  assert.match(await capsule(section), /1 spostamento da fare/);
  await section.getByRole('button', { name: /^Non fatto: .* per Rossi/ }).click();
  state = await saved(page);
  assert.equal(state.tables[2].done, undefined);
  assert.equal(state.res[2].left, undefined);
  await section.getByRole('button', { name: /^Fatto: .* per Rossi/ }).click();
  // One step of "Annulla" takes back both.
  await page.getByRole('tab', { name: 'Pianta', exact: true }).click();
  await page.getByRole('button', { name: 'Annulla' }).click();
  state = await saved(page);
  assert.equal(state.tables[2].done, undefined);
  assert.equal(state.res[2].left, undefined);
  assert.deepEqual(errors, []);
  await context.close();
});

/** Serata on the list, on a state that a reload does not write again. */
async function kept(state = moving(example)) {
  const opened = await openApp(browser, {
    ...PHONE,
    web: true,
    init: [(s) => localStorage.getItem('simSale2') || localStorage.setItem('simSale2', s), JSON.stringify(state)],
    routes: (page) => page.clock.setFixedTime(new Date('2026-12-24T21:10:00+01:00')),
  });
  const section = opened.page.getByRole('tabpanel', { name: 'Serata' });
  await view(section, 'Spostamenti');
  return { ...opened, section };
}

const done = (section) => section.getByRole('button', { name: /^Fatto: .* per Rossi/ }).click();
const undone = (section) => section.getByRole('button', { name: /^Non fatto: .* per Rossi/ }).click();

async function reload(page, section, change) {
  if (change) {
    const state = await saved(page);
    change(state);
    await page.evaluate((s) => localStorage.setItem('simSale2', s), JSON.stringify(state));
  }
  await page.reload();
  await view(section, 'Spostamenti');
}

test('bug 27: "Non fatto" after a reload brings back who "Fatto" sent away', async () => {
  const { page, context, errors, section } = await kept();
  await done(section);
  // As on another device, where the records are in another order, and with the
  // new table dragged since.
  await reload(page, section, (s) => {
    s.tables[2].x += 40;
    s.tables.reverse();
  });
  await undone(section);
  const state = await saved(page);
  assert.equal(state.res[2].left, undefined);
  assert.equal(state.res[2].sentBy, undefined);
  assert.equal(state.res[2].arr, 1185);
  assert.deepEqual(errors, []);
  await context.close();
});

test('bug 27: a departure written again since "Fatto" stays', async () => {
  const { page, context, errors, section } = await kept();
  await done(section);
  // Written by a page that does not note who sent the group away: another minute.
  await reload(page, section, (s) => (s.res[2].left = 1275));
  await undone(section);
  assert.equal((await saved(page)).res[2].left, 1275);
  assert.deepEqual(errors, []);
  await context.close();
});

test('bug 27: "Annulla" of a "Non fatto" leaves it able to be pressed again', async () => {
  const { page, context, errors, section } = await kept();
  await done(section);
  await undone(section);
  await page.getByRole('tab', { name: 'Pianta', exact: true }).click();
  await page.getByRole('button', { name: 'Annulla' }).click();
  await page.getByRole('tab', { name: 'Serata', exact: true }).click();
  await view(section, 'Spostamenti');
  await undone(section);
  assert.equal((await saved(page)).res[2].left, undefined);
  assert.deepEqual(errors, []);
  await context.close();
});

test('bug 27: "Non fatto" of one of two set-ups for the same group leaves who the other sent away', async () => {
  const state = moving(example);
  state.res[0].p = 16;
  state.res.push({ ...state.res[2], id: 4, n: 'Gallo' });
  // The second set-up at the minute of the first, for Rossi too, where Gallo sits.
  Object.assign(state.tables[3], { e: 1300 });
  Object.assign(state.tables[4], { e: 1300, p: 4 });
  Object.assign(state.tables[5], { s: 1300, p: 1 });
  const { page, context, errors, section } = await kept(state);
  await section.getByRole('button', { name: 'Fatto: Unisci R1 e R2 per Rossi', exact: true }).click();
  await section.getByRole('button', { name: 'Fatto: Unisci R3 e R4 per Rossi', exact: true }).click();
  await reload(page, section);
  await section.getByRole('button', { name: 'Non fatto: Unisci R1 e R2 per Rossi', exact: true }).click();
  const { res } = await saved(page);
  assert.deepEqual([res[2].left, res[3].left], [undefined, 1270]);
  assert.deepEqual(errors, []);
  await context.close();
});

test('bug 27: "Non fatto" of a table from storage brings back nobody', async () => {
  const state = moving(example);
  // Joined at 21:40 where it stands: the row and the set-up have the same minute and place.
  state.tables[0].brought = 1200;
  const { page, context, errors, section } = await kept(state);
  await section.getByRole('button', { name: /^Fatto: Aggiungi .* per Rossi/ }).click();
  await section.getByRole('button', { name: /^Fatto: Unisci .* per Rossi/ }).click();
  await section.getByRole('button', { name: /^Non fatto: Aggiungi .* per Rossi/ }).click();
  assert.equal((await saved(page)).res[2].left, 1270);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a table brought from storage is a row with "Fatto" and "Non fatto"', async () => {
  const state = moving(example);
  // Asked for at 21:00 for Bianchi, due at 22:00.
  state.res.push({ id: 4, n: 'Bianchi', t: '22:00', d: 90, p: 4, r: '', sh: 'A' });
  state.tables.push(table({ id: 'g', x: 1800, y: 800, k: 1, p: 4, brought: 1260 }));
  const { page, context, errors, section } = await open(state);
  await view(section, 'Spostamenti');
  const brought = list(section).filter({ hasText: 'per Bianchi' });
  assert.match(
    await brought.innerText(),
    /22:00[\s\S]*Aggiungi .* per Bianchi\s+4 persone alle 22:00\s+1 tavolo da aggiungere/,
  );
  await section.getByRole('button', { name: /^Fatto: Aggiungi .* per Bianchi/ }).click();
  assert.equal((await saved(page)).tables[6].carried, true);
  assert.match(await brought.innerText(), /fatto/);
  await section.getByRole('button', { name: /^Non fatto: Aggiungi .* per Bianchi/ }).click();
  assert.equal((await saved(page)).tables[6].carried, undefined);
  await brought.getByRole('button', { name: /22:00/ }).click();
  const card = section.getByRole('group', { name: 'Spostamento' });
  assert.match(await card.innerText(), /Aggiungi 1 tavolo/);
  assert.equal(await section.locator('.move-made').count(), 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a line shows its move on the plan, and back returns to the list', async () => {
  const { page, context, errors, section } = await open();
  await view(section, 'Spostamenti');
  await section.getByRole('button', { name: /21:40/ }).first().click();
  const card = section.getByRole('group', { name: 'Spostamento' });
  assert.match(await card.innerText(), /21:40\s+Il primo di 2 da fare\s+Unisci .* per Rossi\s+1\s*Porta il tavolo/);
  assert.match(await capsule(section), /21:40\s+spostamento da fare/);
  assert.equal(await section.locator('.move-carried').count(), 1);
  assert.equal(await section.locator('.move-arrow').count(), 1);
  assert.ok(await section.locator('.move-made').getByText('Rossi').isVisible());
  // The table and its arrow stay clear of the card and of the view switch.
  const [drawn, top, bottom] = await Promise.all(
    ['.move-made', '.evening-views', '.move-card'].map((s) => section.locator(s).boundingBox()),
  );
  assert.ok(drawn.y >= top.y + top.height && drawn.y + drawn.height <= bottom.y, JSON.stringify(drawn));
  await card.getByRole('button', { name: 'Spostamento successivo' }).click();
  assert.match(await card.innerText(), /22:05\s+2 di 2 da fare/);
  assert.equal(await page.evaluate(() => window.appBack()), true);
  await list(section).first().waitFor();
  assert.equal(await card.count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

/** What makes a button the main one. */
const look = (locator) =>
  locator.evaluate((e) => {
    const { backgroundColor, color, minHeight, borderRadius, fontSize, fontWeight } = getComputedStyle(e);
    return { backgroundColor, color, minHeight, borderRadius, fontSize, fontWeight };
  });

for (const [device, options] of [
  ['phone', PHONE],
  ['tablet', TABLET],
])
  test(`"Fatto" of the next move is the main button, in the list and on its card: ${device}`, async () => {
    const { page, context, errors, section } = await open(moving(example), options);
    await page.getByRole('tab', { name: 'Pianta', exact: true }).click();
    const main = await look(page.locator('.split.pri'));
    await page.getByRole('tab', { name: 'Serata', exact: true }).click();
    await view(section, 'Spostamenti');
    /** As wide as its box, but for the padding. */
    const wide = async (button, box) => {
      const [a, b] = await Promise.all([button.boundingBox(), box.boundingBox()]);
      assert.ok(a.width >= b.width - 34 && Math.abs(a.x - b.x - (b.x + b.width - a.x - a.width)) < 1);
    };
    const next = section.getByRole('button', { name: /^Fatto: .* per Rossi/ });
    assert.deepEqual(await look(next), main);
    await wide(next, list(section).nth(1));
    // Only the next one: the later move keeps a quiet button.
    const later = await look(section.getByRole('button', { name: /^Fatto: .* per Marchetti/ }));
    assert.notEqual(later.backgroundColor, main.backgroundColor);

    await section.getByRole('button', { name: /21:40/ }).first().click();
    const card = section.getByRole('group', { name: 'Spostamento' });
    const done = card.getByRole('button', { name: /^Fatto/ });
    assert.deepEqual(await look(done), main);
    await wide(done, card);
    await done.click();
    const undo = await look(card.getByRole('button', { name: /^Non fatto/ }));
    assert.equal(undo.backgroundColor, later.backgroundColor);
    assert.deepEqual(errors, []);
    await context.close();
  });

test('with large text "Fatto" stays in sight under a move that scrolls, and the room above', async () => {
  const { page, context, section } = await open(moving(example), { ...PHONE, viewport: { width: 360, height: 740 } });
  await view(section, 'Spostamenti');
  await section.getByRole('button', { name: /21:40/ }).first().click();
  const card = section.getByRole('group', { name: 'Spostamento' });
  const text = card.locator('.move-text');
  const scrolls = () => text.evaluate((e) => e.scrollHeight > e.clientHeight);
  for (const size of ['100%', '130%', '200%']) {
    await page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
    const [room, box, button] = await Promise.all(
      [section, card, card.getByRole('button', { name: /^Fatto/ })].map((l) => l.boundingBox()),
    );
    assert.ok(box.height <= room.height * 0.44 + 1, `${size}: ${box.height}`);
    assert.ok(button.height >= 52 && button.y + button.height <= box.y + box.height, `${size}: ${button.y}`);
    assert.equal(await scrolls(), size === '200%', size);
  }
  // The next move starts from its title.
  await text.evaluate((e) => (e.scrollTop = e.scrollHeight));
  await card.getByRole('button', { name: 'Spostamento successivo' }).click();
  assert.match(await card.innerText(), /per Marchetti/);
  assert.equal(await text.evaluate((e) => e.scrollTop), 0);
  await context.close();
});

test('Pianta, Tavoli and Riepilogo show the plan as it is at each minute', async () => {
  const { page, context, errors, section } = await open();
  // Before the move: the tables as they stand, Colombo late.
  assert.equal(await section.locator('.plan [data-table]').count(), 4);
  assert.equal(await section.locator('[data-table][aria-label*="Colombo"][aria-label*="in ritardo"]').count(), 1);
  assert.match(await capsule(section), /21:10\s+4 seduti$/);
  const slider = section.getByRole('slider', { name: 'Ora della serata' });
  // At the end the tables joined are there, once Colombo is gone.
  await view(section, 'Spostamenti');
  const fatto = section.getByRole('button', { name: /^Fatto/ });
  await fatto.first().click();
  await fatto.first().click();
  await view(section, 'Pianta');
  await slider.focus();
  await page.keyboard.press('End');
  await page.waitForFunction(
    () => document.querySelectorAll('[role="tabpanel"]:not([hidden]) [data-table]').length === 2,
  );
  await view(section, 'Tavoli');
  assert.ok(await section.getByTitle(/^Rossi · 8 persone, dalle 21:45 alle 23:15$/).isVisible());
  await view(section, 'Riepilogo');
  assert.ok(await section.getByText('3 su 3').isVisible());
  assert.equal(await section.getByText('Attesa media').count(), 0);
  assert.equal(await section.getByLabel('Attesa massima').count(), 0);
  await section.getByRole('button', { name: 'Tabella ogni 30 minuti' }).click();
  assert.equal(await section.getByRole('columnheader', { name: 'In attesa' }).count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('without a date there is no "adesso", and "Fatto" marks nobody gone', async () => {
  const state = moving(example);
  delete state.sim.date;
  const { page, context, section } = await open(state);
  await view(section, 'Spostamenti');
  assert.match(await capsule(section), /Spostamenti\s+2 spostamenti da fare/);
  assert.doesNotMatch(await section.innerText(), /tra \d+ min|ATTENZIONE/);
  await section
    .getByRole('button', { name: /^Fatto/ })
    .first()
    .click();
  const after = await saved(page);
  assert.equal(after.tables[2].done, true);
  assert.equal(after.res[2].left, undefined);
  await context.close();
});

test('with no moves a plain sentence says so', async () => {
  const state = moving(example);
  state.tables = state.tables.slice(0, 2).map((t) => ({ ...t, e: undefined }));
  const { context, section } = await open(state);
  await view(section, 'Spostamenti');
  assert.ok(await section.getByText('Nessun tavolo da spostare').isVisible());
  await context.close();
});

test('on a tablet the list is in the panel and the move on the plan beside it', async () => {
  const { context, errors, section } = await open(moving(example), TABLET);
  await view(section, 'Spostamenti');
  assert.equal(await section.getByRole('slider').count(), 0);
  await section.getByRole('button', { name: /21:40/ }).first().click();
  const card = section.getByRole('group', { name: 'Spostamento' });
  const [drawn, box, panel] = await Promise.all(
    ['.move-made', '.move-card', '.evening-side'].map((s) => section.locator(s).boundingBox()),
  );
  assert.ok(drawn.x + drawn.width <= panel.x && drawn.y + drawn.height <= box.y, JSON.stringify(drawn));
  await view(section, 'Tavoli');
  assert.equal(await card.count(), 0);
  assert.ok(await section.getByRole('slider').isVisible());
  assert.deepEqual(errors, []);
  await context.close();
});

/** Where a card stands on the bar, and its corners. */
const stand = (card) =>
  card.evaluate((e) => {
    const [a, bar] = [e, document.querySelector('[role="tablist"]')].map((x) => x.getBoundingClientRect());
    return {
      left: a.left - bar.left,
      right: a.right - bar.right,
      gap: Math.round(bar.top - a.bottom),
      radius: getComputedStyle(e).borderRadius,
    };
  });

test('on a tablet the cards over the bar are as wide as the bar, and both charts end together', async () => {
  const state = moving(example);
  state.sim.close = '23:30';
  for (const [options, gap] of [
    [TABLET, 10],
    [SMALL_TABLET, 8],
  ]) {
    const { page, context, errors, section } = await open(state, options);
    const same = { left: 0, right: 0, gap, radius: '32px' };
    assert.deepEqual(await stand(section.locator('.evening-chart')), same);
    // Marchetti goes away at midnight.
    assert.equal(await section.getByRole('slider').getAttribute('aria-valuemax'), '1440');
    await view(section, 'Spostamenti');
    await section.getByRole('button', { name: /21:40/ }).first().click();
    assert.deepEqual(await stand(section.locator('.move-card')), same);
    await page.getByRole('tab', { name: 'Pianta' }).click();
    const plan = page.getByRole('tabpanel', { name: 'Pianta' });
    await plan.locator('.time-pill').click();
    assert.deepEqual(await stand(plan.locator('.plan-time')), same);
    assert.equal(await plan.getByRole('slider').getAttribute('aria-valuemax'), '1440');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('the hours under the chart keep apart and inside the card, also on a long day', async () => {
  const state = moving(example);
  state.sim.open = '11:00';
  for (const options of [TABLET, SMALL_TABLET, PHONE]) {
    const { context, section } = await open(state, options);
    const hours = await section
      .locator('.time-slider text')
      .evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON()));
    assert.ok(hours.length >= 4, `${hours.length}`);
    hours.slice(1).forEach((b, i) => assert.ok(b.left - hours[i].right >= 4, JSON.stringify([hours[i], b])));
    const card = await section.locator('.evening-chart').boundingBox();
    assert.ok(hours.at(-1).right <= card.x + card.width - 8, JSON.stringify([hours.at(-1), card]));
    await context.close();
  }
});

test('bug 49: a chosen time says so, and the line goes back to now', async () => {
  const { page, context, errors, section } = await open();
  const slider = section.getByRole('slider', { name: 'Ora della serata' });
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  assert.match(await capsule(section), /21:15\s*, scelta/);
  assert.equal(await section.getByRole('button', { name: /^Torna/ }).count(), 0);
  assert.equal(await section.locator('.evening-capsule button').count(), 0);
  await dragTo(page, slider, 21 * 60 + 10, 5);
  await page.waitForFunction(() => !document.querySelector('.evening-capsule.chosen'));
  assert.match(await capsule(section), /21:10\s+4 seduti/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('bug 51: on a tablet the move shown has one "Fatto"', async () => {
  const { context, section } = await open(moving(example), TABLET);
  await view(section, 'Spostamenti');
  await section.getByRole('button', { name: /21:40/ }).first().click();
  assert.equal(await section.getByRole('button', { name: /^Fatto: .* per Rossi/ }).count(), 1);
  assert.equal(await section.getByRole('button', { name: /^Fatto: .* per Marchetti/ }).count(), 1);
  await context.close();
});

const box = (locator) =>
  locator.evaluate((e) => {
    const { backgroundColor, borderTopLeftRadius } = getComputedStyle(e);
    return [backgroundColor, borderTopLeftRadius];
  });

for (const colorScheme of ['light', 'dark']) {
  test(`the boxes in the panel of a tablet are as in the other panels, ${colorScheme}`, async () => {
    const { page, context, errors, section } = await open(moving(example), {
      ...TABLET,
      device: { ...TABLET.device, colorScheme },
    });
    await page.getByRole('tab', { name: 'Prenotazioni', exact: true }).click();
    await booked(page, 'Rossi');
    const brother = await box(page.locator('.panel .card').first());
    await page.getByRole('tab', { name: 'Serata', exact: true }).click();
    await view(section, 'Riepilogo');
    const cards = section.locator('.summary-card');
    assert.equal(await cards.count(), 3);
    for (const card of await cards.all()) assert.deepEqual(await box(card), brother);
    assert.deepEqual(await faint(page), []);
    await view(section, 'Spostamenti');
    // One done, the next one and a later one: three looks.
    const [done, next, later] = await list(section).all();
    assert.deepEqual(await box(next), brother);
    assert.deepEqual(await box(later), brother);
    assert.notEqual((await box(done))[0], brother[0]);
    const edge = (move) => move.evaluate((e) => getComputedStyle(e).borderTopColor);
    assert.equal(await edge(done), brother[0]);
    assert.notEqual(await edge(next), await edge(later));
    assert.deepEqual(await faint(page), []);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('on a phone the boxes of Riepilogo and Spostamenti are as those of Altro', async () => {
  const { page, context, section } = await open();
  await view(section, 'Riepilogo');
  const card = await box(section.locator('.summary-card').first());
  await view(section, 'Spostamenti');
  const move = await box(list(section).nth(2));
  await page.getByRole('tab', { name: 'Altro', exact: true }).click();
  const brother = await box(page.locator('.more .card').first());
  assert.deepEqual([card, move], [brother, brother]);
  await context.close();
});

/** Colombo sits on time until 22:15 where Neri sits at 21:45. */
const sameTable = () => ({
  ...moving(example),
  section: 'bookings',
  res: [
    { id: 1, n: 'Neri', t: '21:45', d: 90, p: 4, r: '', sh: 'A' },
    { id: 3, n: 'Colombo', t: '20:45', d: 90, p: 4, r: '', sh: 'A', arr: 1245 },
  ],
  tables: [table({ id: 'a', x: 1400, y: 200, p: 3, e: 1300 }), table({ id: 'b', x: 1400, y: 200, p: 1, s: 1300 })],
});

const booked = (page, name) =>
  page
    .getByRole('tabpanel', { name: 'Prenotazioni', exact: true })
    .getByRole('listitem')
    .getByRole('button')
    .filter({ has: page.getByText(name, { exact: true }) })
    .click();

test('bug 43: "Arrivato" on a table where another group sits marks it gone', async () => {
  const { page, context, errors } = await open(sameTable());
  await mark(page, 'Neri', 'Arrivato');
  const state = await saved(page);
  assert.equal(state.res[0].arr, 1270);
  assert.equal(state.res[1].left, 1270);
  assert.deepEqual(errors, []);
  await context.close();
});

test('bug 44: "È ancora qui" takes "Andato via" back, also after a reload', async () => {
  const state = sameTable();
  state.res[1].left = 1260;
  const { page, context, errors } = await open(state);
  await mark(page, 'Colombo', 'È ancora qui');
  const after = await saved(page);
  assert.equal(after.res[1].left, undefined);
  assert.equal(after.res[1].arr, 1245);
  assert.equal(await row(page, 'Colombo').getByRole('button', { name: 'Andato via' }).count(), 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('bug 65: "È ancora qui" says who sits there now instead of seating two groups', async () => {
  const state = sameTable();
  state.res[0].arr = 1262;
  state.res[1].left = 1260;
  const { page, context, errors } = await open(state);
  await openList(page);
  assert.ok(await row(page, 'Colombo').getByText('Al suo tavolo ora c’è Neri', { exact: true }).isVisible());
  assert.equal(await row(page, 'Colombo').getByRole('button', { name: 'È ancora qui' }).count(), 0);
  assert.equal((await saved(page)).res[1].left, 1260);
  assert.deepEqual(errors, []);
  await context.close();
});

test('bug 45: the bar of a late group is still there, red whenever its table on the plan is', async () => {
  const { page, context, errors, section } = await open(moving(example), TABLET);
  const bar = section.locator('.times .bar').filter({ hasText: 'Colombo' });
  const table = section.locator('.plan [data-table][aria-label*="Colombo"]');
  const looks = async () => ({
    bar: await bar.evaluate((e) => getComputedStyle(e).backgroundColor),
    table: await table.locator('.top').evaluate((e) => getComputedStyle(e).fill),
    said: [await bar.textContent(), await table.getAttribute('aria-label')].map((t) => t.includes('in ritardo')),
  });
  const slider = section.getByRole('slider', { name: 'Ora della serata' });
  const late = await looks();
  assert.equal(late.bar, late.table);
  assert.deepEqual(late.said, [true, true]);
  // Later on it is still at its table; at 20:30 it was on time.
  await slider.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  assert.deepEqual(await looks(), late);
  await page.keyboard.press('Home');
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');
  const before = await looks();
  assert.notEqual(before.bar, late.bar);
  assert.equal(before.bar, before.table);
  assert.deepEqual(before.said, [false, false]);
  assert.deepEqual(errors, []);
  await context.close();
});

test('bug 45: once marked gone, the late group is over on its bar too', async () => {
  const state = moving(example);
  state.res.find((r) => r.n === 'Colombo').left = 1265;
  const { context, section } = await open(state, TABLET);
  const bar = section.locator('.times .bar').filter({ hasText: 'Colombo' });
  assert.match(await bar.getAttribute('class'), /\bpast\b/);
  assert.equal(await section.locator('.times .bar.late').count(), 0);
  await context.close();
});

test('on another day no bar is late', async () => {
  const { context, section } = await open(moving(example, '2026-12-20'), TABLET);
  await section.locator('.times .bar').first().waitFor();
  assert.equal(await section.locator('.times .bar.late').count(), 0);
  await context.close();
});

test('point 8: in Spostamenti the chosen time stays at the top, and the chart takes it back', async () => {
  for (const options of [PHONE, TABLET]) {
    const { page, context, errors, section } = await open(undefined, options);
    const slider = section.getByRole('slider', { name: 'Ora della serata' });
    await slider.focus();
    await page.keyboard.press('ArrowRight');
    await view(section, 'Spostamenti');
    assert.match(await capsule(section), /21:15\s*, scelta\s+\d+ sedut/);
    assert.equal(await section.getByRole('button', { name: /^Torna/ }).count(), 0);
    assert.equal(await section.locator('.evening-capsule button').count(), 0);
    // The words end the capsule, and keep off its edge.
    assert.equal(await section.locator('.evening-capsule').evaluate((e) => getComputedStyle(e).paddingRight), '18px');
    // A phone has the chart with the plan.
    if (options === PHONE) await view(section, 'Pianta');
    else await view(section, 'Tavoli');
    await dragTo(page, slider, 21 * 60 + 10);
    await view(section, 'Spostamenti');
    await page.waitForFunction(() => !document.querySelector('.evening-capsule.chosen'));
    assert.match(await capsule(section), /21:10\s+2 spostamenti da fare/);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('Pianta and Serata have the same card: play alone, in the middle of it, on every evening', async () => {
  for (const options of [PHONE, TABLET, SMALL_TABLET]) {
    const seen = [];
    // Today and another day.
    for (const date of [undefined, '2026-12-20']) {
      const { page, context, errors, section } = await open(moving(example, date), options);
      const measure = (card) =>
        card.evaluate((e) => {
          const box = e.getBoundingClientRect();
          const keys = [...e.querySelectorAll('button')].map((b) => {
            const r = b.getBoundingClientRect();
            // 44 for the finger, a clear pixel around the circle.
            const clear = getComputedStyle(b).borderTopWidth;
            return [r.width, r.height, r.x - box.x, r.y + r.height / 2 - box.y - box.height / 2, clear];
          });
          return { height: box.height, keys };
        });
      seen.push(await measure(section.locator('.evening-chart')));
      await section.getByRole('slider', { name: 'Ora della serata' }).focus();
      await page.keyboard.press('ArrowRight');
      seen.push(await measure(section.locator('.evening-chart')));
      await page.getByRole('tab', { name: 'Pianta' }).click();
      const plan = page.getByRole('tabpanel', { name: 'Pianta' });
      await plan.locator('.time-pill').click();
      seen.push(await measure(plan.locator('.evening-chart')));
      // No way back anywhere, with the chart open or closed, and no title nor X.
      assert.equal(await plan.getByRole('button', { name: /^Torna/ }).count(), 0);
      assert.equal(await plan.getByRole('button', { name: 'Chiudi', exact: true }).count(), 0);
      await plan.locator('.time-pill').click();
      assert.equal(await plan.getByRole('button', { name: /^Torna/ }).count(), 0);
      assert.deepEqual(errors, []);
      await context.close();
    }
    const [first] = seen;
    assert.equal(first.keys.length, 1);
    const [width, height, , middle, clear] = first.keys[0];
    assert.deepEqual([width, height, clear], [44, 44, '1px']);
    assert.ok(Math.abs(middle) <= 0.5, `${middle}`);
    for (const other of seen) assert.deepEqual(other, first);
  }
});
