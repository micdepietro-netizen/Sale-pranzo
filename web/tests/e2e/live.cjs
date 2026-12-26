// What a test does in Live, as a waiter does it.
const assert = require('node:assert/strict');

const tab = (page, name) => page.getByRole('tab', { name, exact: true }).click();
const live = (page) => page.getByRole('tabpanel', { name: 'Live', exact: true });
const row = (page, name) =>
  live(page)
    .getByRole('listitem')
    .filter({ has: page.getByText(name, { exact: true }) });

/** Goes to Live and, on a phone, to its list. */
async function openList(page) {
  await tab(page, 'Live');
  const list = live(page).getByRole('radio', { name: 'Elenco', exact: true });
  if (await list.count()) await list.click();
}

/** Longer than the moment a press does nothing for after a mark or a new sheet. */
const settle = (page) => page.waitForTimeout(600);

/**
 * Presses the button of the row of a group: "Arrivato", "Andato via" or "È ancora qui".
 * On a tablet the first two are arrows, named with the group too.
 */
async function mark(page, name, button) {
  await openList(page);
  await settle(page);
  const called = new RegExp(`^${button}(, ${name})?$`);
  await row(page, name).getByRole('button', { name: called }).click();
}

/**
 * The back button on Pianta when there is nothing there to close: it goes to
 * Live, the section the app opens on. Comes back to Pianta.
 */
async function nothingToClose(page) {
  assert.equal(await page.evaluate(() => window.appBack()), true);
  assert.equal(await page.getByRole('tab', { name: 'Live', exact: true }).getAttribute('aria-selected'), 'true');
  await tab(page, 'Pianta');
}

module.exports = { live, row, openList, settle, mark, nothingToClose };
