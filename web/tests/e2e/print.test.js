// Print: the view, the file saved inside Claude and the Android app.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { idle, launch, openApp } = browserHelpers;
let browser;
before(async () => (browser = await launch()));
after(() => browser.close());

const noDialog = () => (window.print = () => (window.__printed = true));
const stampa = (page) => page.getByRole('button', { name: 'Stampa' });
const title = (page) => page.getByRole('heading', { level: 1, includeHidden: true, name: /Disposizione/ });
const printed = (page) => page.locator('[data-table]:visible');

/** Renames the evening in the saved state and reloads. */
async function rename(page, name) {
  await page.evaluate((n) => {
    const state = JSON.parse(localStorage.getItem('simSale2'));
    localStorage.setItem('simSale2', JSON.stringify({ ...state, name: n }));
  }, name);
  await page.reload();
  await idle(page);
}

test('print in the browser fills the print view and empties it afterwards', async () => {
  const { page, context, errors } = await openApp(browser, { init: noDialog });
  await rename(page, 'Prova');
  assert.equal(await title(page).count(), 0);
  await stampa(page).click();
  assert.equal(await page.evaluate(() => window.__printed), true);
  await page.getByText(/Se non si apre la finestra di stampa/).waitFor();
  await page.emulateMedia({ media: 'print' });
  assert.equal((await page.getByRole('heading', { level: 1 }).first().textContent()).trim(), 'Disposizione Prova');
  assert.equal(await page.getByRole('row').count(), 18);
  assert.equal(await printed(page).count(), 17);
  assert.ok((await page.locator('g.distances text:visible').count()) > 10);
  for (const room of ['Saletta', 'Rettangolare', 'Quadrata']) {
    assert.equal(await page.locator('svg text:visible', { hasText: room + ' ·' }).count(), 1, room);
  }
  assert.equal(await stampa(page).count(), 0);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await title(page).waitFor({ state: 'detached' });
  assert.equal(await page.locator('[data-table]').count(), 17);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the printed text is at least 7 pt on A4 landscape', async () => {
  const { page, context } = await openApp(browser, { init: noDialog });
  await stampa(page).click();
  await page.emulateMedia({ media: 'print' });
  // A4 landscape less 10 mm each side, at 96 px per inch.
  await page.setViewportSize({ width: 1047, height: 718 });
  const smallest = await page.evaluate(() =>
    Math.min(
      ...[...document.querySelectorAll('svg text, svg tspan')]
        .filter((e) => e.getBoundingClientRect().width > 0)
        .map((e) => parseFloat(getComputedStyle(e).fontSize) * e.ownerSVGElement.getScreenCTM().a * 0.75),
    ),
  );
  assert.ok(smallest >= 7, `smallest text: ${smallest.toFixed(1)} pt`);
  await context.close();
});

test('printing in dark theme uses light colors', async () => {
  const colors = [];
  for (const colorScheme of ['light', 'dark']) {
    const { page, context } = await openApp(browser, { init: noDialog, device: { colorScheme } });
    await stampa(page).click();
    await page.emulateMedia({ media: 'print', colorScheme });
    colors.push(
      await page.evaluate(() =>
        ['body', 'h1', 'td', 'svg .floor', 'svg .table .top', 'svg .walls rect', 'svg .table text'].map((s) => {
          const e = [...document.querySelectorAll(s)].find((x) => !x.closest('#app'));
          const c = getComputedStyle(e);
          return [s, c.backgroundColor, c.color, c.fill];
        }),
      ),
    );
    await context.close();
  }
  assert.deepEqual(colors[1], colors[0]);
  assert.equal(colors[1][0][1], 'rgb(255, 255, 255)');
});

test('a touched table does not change the print', async () => {
  const { page, context } = await openApp(browser, { init: noDialog });
  const view = () => page.locator('#printView').innerHTML();
  await stampa(page).click();
  const plain = await view();
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.locator('[data-table="Q2"]').focus();
  await page.keyboard.press('Enter');
  await stampa(page).click();
  assert.equal(await view(), plain);
  await context.close();
});

test('print inside Claude saves a file complete by itself, and says when it cannot', async () => {
  for (const [save, expected] of [
    ['ok', /File salvato/],
    ['declined', /Salvataggio annullato/],
    ['broken', /Qui non posso salvare il file/],
  ]) {
    const init = (mode) => {
      window.claude = {
        use: async () => ({
          save: async (file) => {
            window.__file = file;
            if (mode === 'declined') throw Object.assign(new Error('no'), { code: 'declined' });
            if (mode === 'broken') throw new Error('no');
          },
        }),
      };
    };
    const { page, context, errors } = await openApp(browser, { init: [init, save], device: { colorScheme: 'dark' } });
    await stampa(page).click();
    await page.getByText(expected).waitFor();
    const file = await page.evaluate(() => window.__file);
    assert.equal(file.filename, 'Disposizione 31-12.html');
    assert.match(file.data, /^<!DOCTYPE html>.*<script>addEventListener\('load'.*<\/script><\/body><\/html>$/s);
    assert.doesNotMatch(file.data, /var\(|light-dark\(/);
    assert.equal(await title(page).count(), 0);
    if (save === 'ok') {
      const alone = await context.newPage();
      await alone.setContent(file.data.replace(/<script>.*<\/script>/s, ''));
      assert.equal(await alone.locator('[data-table]').count(), 17);
      assert.equal(await alone.getByRole('row').count(), 18);
      const look = await alone.evaluate(() => {
        const css = (s) => getComputedStyle(document.querySelector(s));
        return {
          floor: css('svg .floor').fill,
          joints: css('svg .joints').fill,
          text: css('svg .table text').textAnchor,
          width: document.querySelector('svg').getBoundingClientRect().width,
          font: document.fonts.check('12px Inter') && [...document.fonts].some((f) => f.family.includes('Inter')),
        };
      });
      assert.notEqual(look.floor, 'rgb(0, 0, 0)');
      assert.equal(look.joints, 'none');
      assert.equal(look.text, 'middle');
      assert.ok(look.width > 600);
      assert.equal(look.font, true);
      // The labels of vertical tables stay turned.
      const unturned = await alone.evaluate(
        () =>
          [...document.querySelectorAll('g[transform]')].filter((g) => getComputedStyle(g).transform === 'none').length,
      );
      assert.ok((await alone.locator('g[transform^="rotate"]').count()) > 0);
      assert.equal(unturned, 0);
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('print in the Android app uses the app and keeps the view until the next touch', async () => {
  const init = () => (window.AndroidApp = { print: (t) => (window.__androidPrint = t) });
  const { page, context, errors } = await openApp(browser, { init });
  await stampa(page).click();
  assert.equal(await page.evaluate(() => window.__androidPrint), 'Disposizione 31/12');
  assert.equal(await title(page).count(), 2);
  await page.mouse.click(5, 500);
  await title(page).waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('print is off while the tables are being arranged', async () => {
  const { page, context } = await openApp(browser);
  await page.evaluate(() => {
    const button = document.querySelector('[aria-label="Stampa"]');
    window.seen = [];
    new MutationObserver(() => window.seen.push(button.disabled)).observe(button, { attributes: true });
  });
  await page.getByRole('button', { name: 'Disponi i tavoli' }).click();
  await idle(page);
  assert.deepEqual(await page.evaluate(() => window.seen), [true, false]);
  await context.close();
});
