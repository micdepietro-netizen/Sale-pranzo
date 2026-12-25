// The sheet of a phone rises as much as its content asks, up to under the
// controls at the top, and scrolls only there.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { launch, openApp, openCard } = browserHelpers;

/** The capsule and a gap under the margin of the top: see controls.css. */
const LIMIT = 12 + 60;

let browser;
before(async () => (browser = await launch()));
after(() => browser.close());

const open = (width, height) =>
  openApp(browser, { viewport: { width, height }, device: { hasTouch: true, isMobile: true } });
const sheet = (page) => page.getByRole('dialog');
const measure = (page) =>
  sheet(page).evaluate((panel) => {
    const body = panel.querySelector('.panel-body');
    return { top: panel.getBoundingClientRect().top, hidden: body.scrollHeight - body.clientHeight };
  });
/** Nothing scrolls, or the sheet is as high as it can be. */
async function asHighAsAsked(page, what) {
  const { top, hidden } = await measure(page);
  assert.ok(top >= LIMIT - 1, `${what}: the sheet stops under the controls, ${top}`);
  if (hidden > 0) assert.ok(top <= LIMIT + 1, `${what}: ${hidden} px hidden with room above, ${top}`);
  return hidden;
}

for (const [width, height] of [
  [412, 839],
  [412, 915],
  [360, 740],
]) {
  test(`the card of a table rises to its content, ${width} x ${height}`, async () => {
    const { page, context, errors } = await open(width, height);
    await openCard(page.locator('#section-plan [data-table="Q2"]'));
    for (const shape of ['In linea', 'A L', 'A U']) {
      await sheet(page).getByRole('radio', { name: shape }).click();
      for (const manual of [false, true]) {
        await sheet(page).getByRole('switch', { name: 'Manuale' }).setChecked(manual);
        await page.waitForTimeout(300);
        const what = `${shape}, manual ${manual}`;
        const hidden = await asHighAsAsked(page, what);
        if (height >= 839 && shape !== 'A U') assert.equal(hidden, 0, what);
      }
    }
    assert.deepEqual(errors, []);
    await context.close();
  });

  test(`a new booking with its answer, ${width} x ${height}`, async () => {
    const { page, context, errors } = await open(width, height);
    await page.getByRole('tab', { name: 'Prenotazioni', exact: true }).click();
    await page.getByRole('button', { name: 'Aggiungi', exact: true }).click();
    await sheet(page).waitFor();
    await page.waitForTimeout(1500);
    const hidden = await asHighAsAsked(page, 'a new booking');
    if (height >= 839) assert.equal(hidden, 0);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('on a short phone the card of a table and the seats by side fit, 360 x 740', async () => {
  const { page, context, errors } = await open(360, 740);
  await openCard(page.locator('#section-plan [data-table="Q2"]'));
  await page.waitForTimeout(500);
  assert.equal((await measure(page)).hidden, 0);
  await sheet(page).getByRole('switch', { name: 'Manuale' }).setChecked(true);
  await sheet(page).getByRole('button', { name: 'Posti per lato' }).click();
  const top = await page.locator('dialog.seats').evaluate((d) => d.getBoundingClientRect().top);
  assert.ok(top >= LIMIT - 1, `the popup stops where the sheet does, ${top}`);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a phone held sideways and large text: the sheet still leaves the capsule', async () => {
  for (const [width, height, large] of [
    [740, 360, false],
    [360, 740, true],
  ]) {
    const { page, context, errors } = await open(width, height);
    if (large) await page.addStyleTag({ content: 'html { font-size: 130% }' });
    await openCard(page.locator('#section-plan [data-table="Q2"]'));
    await page.waitForTimeout(500);
    const capsule = await page.locator('#section-plan .top-row > .glass').first().boundingBox();
    const { top } = await measure(page);
    assert.ok(top >= capsule.y + capsule.height - 1, `${width}: ${top} under ${capsule.y + capsule.height}`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('with no plan left over the sheet the view stays where it was', async () => {
  const { page, context, errors } = await open(412, 839);
  const view = () =>
    page.locator('#section-plan .plan > g').evaluate((g) => getComputedStyle(g).transform.split(',')[0]);
  const scale = await view();
  await openCard(page.locator('#section-plan [data-table="Q2"]'));
  await sheet(page).getByRole('radio', { name: 'A U' }).click();
  await page.waitForTimeout(800);
  // The sheet reaches the capsule: nothing is drawn smaller to fit in a sliver.
  assert.equal(await view(), scale);
  await sheet(page).getByRole('button', { name: 'Chiudi' }).click();
  await sheet(page).waitFor({ state: 'detached' });
  assert.equal(await view(), scale);
  assert.deepEqual(errors, []);
  await context.close();
});
