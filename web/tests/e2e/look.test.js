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
