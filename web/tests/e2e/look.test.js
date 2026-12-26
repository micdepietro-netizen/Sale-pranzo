// The owner's small corrections of looks: pressed buttons, popups, large text and
// the other points of the pass on the graphics.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import timed from './timed.cjs';

const { launch } = browserHelpers;
const { PHONE, TABLET, openTimed } = timed;

const SMALL = { ...TABLET, viewport: { width: 960, height: 600 } };
const NARROW = { ...PHONE, viewport: { width: 360, height: 740 } };

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const themed = (options, colorScheme) => ({ ...options, device: { ...options.device, colorScheme } });
const open = (options = PHONE) => openTimed(browser, options);
const tab = (page, name) => page.getByRole('tab', { name, exact: true }).click();
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const css = (target, property) => target.evaluate((e, p) => getComputedStyle(e)[p], property);
const large = (page) => page.addStyleTag({ content: 'html { font-size: 130% }' });

/** The background image of a button while the mouse is held on it. */
async function pressed(page, target) {
  const box = await target.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  const image = await css(target, 'backgroundImage');
  // Let go outside, so that nothing is clicked.
  await page.mouse.move(0, 0);
  await page.mouse.up();
  return image;
}

test('a pressed button gets darker, or lighter on the dark theme, and one that is off does not', async () => {
  for (const [scheme, shade] of [
    ['light', 'rgba(0, 0, 0, 0.18)'],
    ['dark', 'rgba(255, 255, 255, 0.16)'],
  ]) {
    const { page, context, errors } = await open(themed(PHONE, scheme));
    await tab(page, 'Altro');
    const row = page.locator('.more .row', { hasText: 'Spazi minimi' });
    const before = await row.boundingBox();
    assert.ok((await pressed(page, row)).includes(shade), scheme);
    assert.deepEqual(await row.boundingBox(), before, 'it does not shrink');
    assert.ok(!(await css(row, 'backgroundImage')).includes(shade), 'only while pressed');
    await row.evaluate((e) => (e.disabled = true));
    assert.ok(!(await pressed(page, row)).includes(shade), 'off');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('on the dark theme a confirmation is lighter than the sheets, with a thin edge', async () => {
  const { page, context, errors } = await open(themed(PHONE, 'dark'));
  await button(page, 'Opzioni per disporre').click();
  await button(page, 'Svuota la pianta').click();
  const popup = page.locator('dialog.confirm');
  assert.equal(await css(popup, 'backgroundColor'), 'rgb(58, 70, 75)');
  assert.match(await css(popup, 'boxShadow'), /rgba\(255, 255, 255, 0\.3\)/);
  assert.deepEqual(errors, []);
  await context.close();
});

const box = (target) => target.boundingBox();
/** Lines taken by the text of an element. */
const lines = (target) =>
  target.evaluate((e) => {
    const range = document.createRange();
    range.selectNodeContents(e);
    return new Set([...range.getClientRects()].map((r) => Math.round(r.bottom))).size;
  });
const more = async (page, name) => {
  await tab(page, 'Altro');
  await page.locator('.more').getByRole('button', { name }).first().click();
};
/** Runs the checks on a page and closes it, with no error on the way. */
async function on(options, check) {
  const { page, context, errors } = await open(options);
  await check(page);
  assert.deepEqual(errors, []);
  await context.close();
}

test('two buttons side by side are as tall and as wide as each other', () =>
  on(PHONE, async (page) => {
    await more(page, /^Serate salvate/);
    await button(page, 'Nuova serata').click();
    const [quiet, main] = [await box(button(page, 'Annulla')), await box(button(page, 'Crea la serata'))];
    assert.deepEqual([quiet.height, quiet.width], [52, main.width]);
    assert.equal(main.height, 52);
    await button(page, 'Annulla').click();
    await button(page, 'Indietro').click();
    await more(page, /^Copia o carica/);
    assert.equal((await box(button(page, 'Copia'))).height, 52);
  }));

test('the room buttons keep their names whole with large text, and stand clear of the plan', () =>
  on(NARROW, async (page) => {
    await large(page);
    const rooms = page.getByRole('group', { name: 'Sale', exact: true });
    await page.waitForFunction(() => {
      const strip = document.querySelector('#section-plan .rooms');
      return strip.scrollWidth <= strip.clientWidth;
    });
    assert.ok(await rooms.isVisible());
    const main = page.locator('.dock .split-main');
    assert.equal(await lines(main), 1, '"Disponi i tavoli" on one line');
    assert.ok(await main.evaluate((e) => e.scrollWidth <= e.clientWidth));
  }));

test('with large text the figures of a tablet keep their lines and the capsule of Serata has room', () =>
  on(TABLET, async (page) => {
    await large(page);
    assert.equal(await lines(page.locator('.legend p b')), 1);
    assert.equal(await lines(page.locator('.legend p span')), 1);
    await tab(page, 'Serata');
    assert.equal(await css(page.locator('.evening-capsule'), 'paddingTop'), '6px');
  }));

test('the examples of the server fields are in the gray of the other second words', () =>
  on(themed(PHONE, 'dark'), async (page) => {
    await more(page, /^Impostazioni collegamento/);
    const color = await page
      .locator('.server-form input[placeholder]')
      .first()
      .evaluate((e) => getComputedStyle(e, '::placeholder').color);
    assert.equal(color, 'rgb(174, 184, 187)');
  }));

test('"Salva" keeps its width when it says "Salvata", and the headings start with the title', () =>
  on(PHONE, async (page) => {
    await tab(page, 'Altro');
    const save = page.locator('.more .link.action .mini');
    const { width } = await box(save);
    await save.click();
    await page.getByRole('button', { name: 'Salvata' }).waitFor();
    assert.equal((await box(save)).width, width);
    const left = (q) =>
      page
        .locator(q)
        .first()
        .evaluate((e) => e.getBoundingClientRect().left + parseFloat(getComputedStyle(e).paddingLeft));
    assert.equal(await left('.more-group'), await left('.more h1'));
  }));

test('on a tablet the boxes of Altro end where the bar does', () =>
  on(TABLET, async (page) => {
    await tab(page, 'Altro');
    const right = async (q) => {
      const b = await box(page.locator(q).first());
      return b.x + b.width;
    };
    assert.equal(await right('.more-list .card'), await right('.tabbar'));
  }));

test('the table every 30 minutes has the margins of the other boxes, a move its title in the middle', () =>
  on(PHONE, async (page) => {
    await tab(page, 'Serata');
    await page.getByRole('radio', { name: 'Riepilogo' }).click();
    await button(page, 'Tabella ogni 30 minuti').click();
    const table = page.locator('.half-hours table');
    assert.equal(await css(table, 'borderTopLeftRadius'), '24px');
    assert.equal(await css(table.locator('tbody th').first(), 'paddingLeft'), '16px');
  }));

test('the examples of Spazi minimi do not write one number over a line', () =>
  on(PHONE, async (page) => {
    await more(page, /^Spazi minimi/);
    const { seat, lane } = await page.locator('.spaces-drawing').evaluate((svg) => {
      const measures = [...svg.querySelectorAll('.measure')];
      const of = (text) => measures.filter((m) => m.textContent === text).at(-1);
      return {
        seat: of('45').querySelector('rect').getBoundingClientRect().bottom,
        lane: of('90').querySelector('path').getBoundingClientRect().top,
      };
    });
    assert.ok(lane > seat, `${lane} ${seat}`);
  }));

test('a question stacks its buttons when their words do not fit side by side', () =>
  on(NARROW, async (page) => {
    await button(page, 'Opzioni per disporre').click();
    await button(page, 'Svuota la pianta').click();
    const popup = page.locator('dialog.confirm');
    const [no, yes] = [popup.locator('button').first(), popup.locator('button').last()];
    assert.equal((await box(yes)).y, (await box(no)).y, 'short words stay side by side');
    await yes.evaluate((e) => (e.textContent = 'Apri impostazioni di Android'));
    assert.ok((await box(yes)).y > (await box(no)).y);
    assert.ok(await yes.evaluate((e) => e.scrollWidth <= e.clientWidth));
  }));

test('the limits of "Come disporli" fade with the rest during a search', () =>
  on(PHONE, async (page) => {
    await button(page, 'Opzioni per disporre').click();
    await page
      .locator('.panel fieldset')
      .first()
      .evaluate((e) => (e.disabled = true));
    assert.equal(await css(page.locator('.limit > span').first(), 'opacity'), '0.4');
    assert.equal(await css(page.locator('.limit-field').first(), 'opacity'), '0.4');
  }));

test('a long name is cut before it takes the place of the print button', async () => {
  for (const [options, big] of [
    [TABLET, false],
    [TABLET, true],
    [SMALL, false],
    [SMALL, true],
  ]) {
    const state = await timed.timedState(browser);
    state.name = 'Vigilia di Natale con la famiglia Bartolomei';
    const { page, context } = await openTimed(browser, { ...options, state });
    if (big) await large(page);
    await page.waitForFunction(() => {
      const end = document.querySelector('#section-plan .top-row .undo').getBoundingClientRect().right;
      const start = document.querySelector('#section-plan .dock .tools').getBoundingClientRect().left;
      return end <= start;
    });
    await context.close();
  }
});

test('on a small tablet the time of the capsule keeps to its own margin', () =>
  on(SMALL, async (page) => {
    await page.locator('[data-table="R5"]').press('Enter');
    assert.equal(await css(page.locator('.name-capsule'), 'paddingRight'), '4px');
  }));

test('on a short phone the wall keeps clear of the room buttons', () =>
  on(NARROW, async (page) => {
    await page.waitForFunction(() => {
      const strip = document.querySelector('#section-plan .rooms').getBoundingClientRect();
      const wall = document.querySelector('#section-plan .walls').getBoundingClientRect();
      return wall.top - strip.bottom >= 6;
    });
  }));
