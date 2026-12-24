// The two pages seen before the app, the setup of the Android app and the first
// page of the server, look like the app.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import browserHelpers from '../browser.cjs';
import coverage from '../coverage.cjs';
import sharing from './sharing.cjs';
import { CONFIG, browser, server, useServer } from './android.kit.mjs';

const { openApp } = browserHelpers;
const { button, tab } = sharing;

useServer();

const PHONE = { width: 412, height: 915 };

const look = (locator, names) =>
  locator.evaluate((el, list) => Object.fromEntries(list.map((n) => [n, getComputedStyle(el)[n]])), names);

const MAIN = ['minHeight', 'borderTopLeftRadius', 'backgroundColor', 'color', 'fontWeight', 'fontFamily'];
const wordsOf = (labels) => labels.map((l) => l.firstChild.textContent.trim());
/** The light edge of a main button, there in the dark theme. */
const edgeOf = async (locator) =>
  (await look(locator, ['boxShadow'])).boxShadow.match(/rgba?\([^)]*\) 0px 0px 0px 1px inset/)?.[0];
const COLORS = ['backgroundColor', 'color', 'fontFamily'];

/** The app itself, to compare with. */
async function appLook(colorScheme) {
  const { page, context } = await openApp(browser, { viewport: PHONE, device: { colorScheme } });
  const main = await look(page.locator('.split.pri'), MAIN);
  const edge = await edgeOf(page.locator('.split.pri'));
  assert.ok(edge);
  const body = await look(page.locator('body'), COLORS);
  await tab(page, 'Altro');
  await button(page, 'Impostazioni collegamento').click();
  const field = await look(page.getByLabel('Indirizzo del server'), COLORS);
  const questions = await page.locator('.server-form label').evaluateAll(wordsOf);
  const card = await look(page.locator('.server-form'), ['backgroundColor', 'borderTopLeftRadius']);
  await context.close();
  return { questions, main, edge, body, field, card };
}

async function open(url, options) {
  const context = await browser.newContext({ viewport: PHONE, reducedMotion: 'reduce', ...options });
  const page = await context.newPage();
  await coverage.start(page);
  await page.goto(url);
  return { page, close: async () => (await coverage.stop(page), context.close()) };
}

for (const colorScheme of ['light', 'dark']) {
  test(`the two pages have the colors, fields and buttons of the app, ${colorScheme}`, async () => {
    const app = await appLook(colorScheme);

    const setup = await open('file://' + CONFIG, { colorScheme });
    assert.deepEqual(await look(setup.page.locator('body'), COLORS), app.body);
    assert.deepEqual(await look(setup.page.locator('form'), Object.keys(app.card)), app.card);
    assert.deepEqual(await look(setup.page.locator('#save'), MAIN), app.main);
    assert.equal(await edgeOf(setup.page.locator('#save')), app.edge);
    // The same questions, by the same names and in the same order.
    assert.deepEqual(await setup.page.locator('label').evaluateAll(wordsOf), app.questions);
    for (const input of await setup.page.locator('input').all()) {
      assert.deepEqual(await look(input, COLORS), app.field);
      assert.deepEqual(await look(input, ['height', 'borderTopLeftRadius', 'fontSize']), {
        height: '44px',
        borderTopLeftRadius: '22px',
        fontSize: '16px',
      });
    }
    await setup.close();

    const first = await open(server.url, { colorScheme });
    const { page } = first;
    assert.equal((await look(page.locator('html'), COLORS)).backgroundColor, app.body.backgroundColor);
    assert.equal((await look(page.locator('body'), COLORS)).color, app.body.color);
    assert.deepEqual(await look(page.getByRole('link', { name: 'Apri il simulatore' }), MAIN), app.main);
    assert.equal(await edgeOf(page.getByRole('link', { name: 'Apri il simulatore' })), app.edge);
    await first.close();
  });
}

test('the first page of the server: the main button is the app on Android, the simulator elsewhere', async () => {
  const android = 'Mozilla/5.0 (Linux; Android 15; Pixel 8) Chrome/140 Mobile';
  for (const [userAgent, main, second] of [
    [undefined, '.open', '.get'],
    [android, '.get', '.open'],
  ]) {
    const { page, close } = await open(server.url, { userAgent });
    // This server has no APK to offer: the page as it is with one.
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('.hide')) el.classList.remove('hide');
      if (/Android/.test(navigator.userAgent)) document.documentElement.classList.add('apk');
    });
    const height = async (at) => (await look(page.locator(at), ['minHeight'])).minHeight;
    assert.deepEqual([await height(main), await height(second)], ['52px', '48px']);
    const [a, b] = await Promise.all([main, second].map((at) => page.locator(at).boundingBox()));
    assert.ok(a.y < b.y, 'the main one is above');
    await close();
  }
});

test('the setup page: a problem is red, the wait is not', async () => {
  const { page, close } = await open('file://' + CONFIG);
  const colorOf = async (at) => (await look(page.locator(at), ['color'])).color;
  await page.click('#save');
  const red = await colorOf('#e-pin');
  const edge = async () => (await look(page.locator('#pin'), ['outlineStyle'])).outlineStyle;
  assert.equal(await edge(), 'solid');

  // A server that never answers, then one that is not there.
  let refuse;
  await page.route('http://100.64.0.5/**', (r) => new Promise((done) => (refuse = () => done(r.abort()))));
  for (const [id, value] of Object.entries({ device: 'Tablet', name: 'Anna', server: '100.64.0.5', pin: '123456' }))
    await page.fill('#' + id, value);
  await page.click('#save');
  await page.getByText('Verifica del collegamento').waitFor();
  assert.equal(await colorOf('#status'), await colorOf('body'));
  assert.equal(await edge(), 'none', 'the filled field is as before');
  refuse();
  await page.getByText(/non risponde/).waitFor();
  assert.equal(await colorOf('#status'), red);
  await close();
});
