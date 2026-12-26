// What the browser tests of shared editing do in Altro.
const { PIN } = require('../server.cjs');

const button = (page, name) => page.getByRole('button', { name, exact: true });
const tab = (page, name) => page.getByRole('tab', { name, exact: true }).click();
const table = (page, id) => page.locator(`[data-table="${id}"]`);
const people = (page) => page.getByRole('list', { name: 'Persone collegate' }).getByRole('listitem');
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));

/** Waits for a text to be on screen. */
const says = (page, text, timeout = 20000) => page.getByText(text).first().waitFor({ state: 'visible', timeout });
/** The state of shared editing is "collegato". */
const connected = (page) =>
  page
    .getByRole('status')
    .filter({ hasText: /^collegato$/ })
    .waitFor({ state: 'visible', timeout: 30000 });

/** From the browser's form in Altro; ends on the list of Altro when it goes well. */
async function connect(page, name, device, pin = PIN) {
  await tab(page, 'Altro');
  await button(page, 'Impostazioni collegamento').click();
  await page.getByLabel('Il tuo nome').fill(name);
  await page.getByLabel('Dispositivo').fill(device);
  await page.getByLabel('Codice di accesso').fill(pin);
  await button(page, 'Collega').click();
  if (pin !== PIN) return;
  await says(page, 'Collegato al server.');
  await back(page);
}

/** To the list of Altro, on a tablet or on a phone. */
async function back(page) {
  const arrow = button(page, 'Indietro');
  if (await arrow.isVisible()) await arrow.click();
}

async function evenings(page) {
  await tab(page, 'Altro');
  await page.getByRole('button', { name: /^Serate salvate/ }).click();
}

/** Saves what is on screen on the server under the name. */
async function share(page, name) {
  await tab(page, 'Altro');
  await back(page);
  await page.locator('.open-edit').click();
  const card = page.getByRole('form', { name: 'Serata aperta' });
  await card.getByRole('textbox', { name: 'Nome' }).fill(name);
  await card.getByRole('button', { name: 'Salva' }).click();
  await row(page, name).getByText('aperta', { exact: true }).waitFor();
  await back(page);
}

/** The line of a saved evening. */
const row = (page, name) =>
  page.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Altre azioni per ' + name }) });

async function openShared(page, name) {
  await evenings(page);
  await row(page, name).getByRole('button', { name: 'Apri', exact: true }).click();
  await row(page, name).getByText('aperta', { exact: true }).waitFor();
  await back(page);
}

/** Touches a table with the keys and comes back to it, where the keys act. */
async function choose(page, id) {
  await tab(page, 'Pianta');
  // Hidden until the section is drawn: it would not take the focus.
  await table(page, id).waitFor();
  await table(page, id).focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'Chiudi');
  await table(page, id).focus();
}

/**
 * Marks a table with a click, which opens no card, and gives it the focus: there
 * the keys act, on a tablet too, whose card leaves the plan out of their reach.
 */
async function mark(page, id) {
  await tab(page, 'Pianta');
  await table(page, id).waitFor();
  await table(page, id).click({ force: true });
  await table(page, id).focus();
}

/** Waits until the saved state of the page passes check(state, args). */
async function until(page, check, args) {
  await page.waitForFunction(
    ([fn, a]) => new Function('s', 'a', 'return (' + fn + ')(s, a)')(JSON.parse(localStorage.getItem('simSale2')), a),
    [check.toString(), args],
    { timeout: 30000 },
  );
}

/** The id and position of the table shown under a label. */
async function at(page, label) {
  const i = +(await table(page, label).getAttribute('data-index'));
  return (await saved(page)).tables[i];
}

/** The label of a table now: it follows the position. */
async function labelOf(page, id) {
  const i = (await saved(page)).tables.findIndex((t) => t.id === id);
  await tab(page, 'Pianta');
  return page.locator(`[data-table][data-index="${i}"]`).getAttribute('data-table');
}

module.exports = {
  labelOf,
  mark,
  at,
  back,
  button,
  choose,
  connect,
  connected,
  evenings,
  openShared,
  people,
  row,
  saved,
  says,
  share,
  tab,
  table,
  until,
};
