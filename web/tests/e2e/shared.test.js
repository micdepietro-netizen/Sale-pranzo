// Two people edit the same evening from two devices, through the real server.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';
import sharing from './sharing.cjs';

const { fingers, launch, openApp } = browserHelpers;
const { PIN, buildServer, startServer } = serverHelpers;
const {
  at,
  back,
  button,
  choose,
  mark,
  connect,
  connected,
  evenings,
  labelOf,
  openShared,
  people,
  row,
  saved,
  says,
  share,
  tab,
  table,
  until,
} = sharing;

let browser;
let build;
let server;
before(async () => {
  build = buildServer();
  server = await startServer(build);
  browser = await launch();
});
after(async () => {
  await browser.close();
  await server.stop();
});

const open = () => openApp(browser, { url: server.url + '/app' });
const byId = (state) => Object.fromEntries(state.tables.map((t) => [t.id, t]));
const dialog = (page, name) => page.getByRole('dialog', { name });
const request = (path, options) => fetch(server.url + path, { headers: { 'x-pin': PIN, 'x-format': '2' }, ...options });
const onServer = async (name) => (await (await request('/api/serata?name=' + encodeURIComponent(name))).json()).doc;

/** Anna and Marco on a new shared evening. */
async function two(name) {
  const a = await open();
  const b = await open();
  await connect(a.page, 'Anna', 'Tablet');
  await share(a.page, name);
  await connect(b.page, 'Marco', 'Telefono');
  await openShared(b.page, name);
  return [a, b];
}

async function end(...apps) {
  for (const { errors, context } of apps) {
    assert.deepEqual(errors, []);
    await context.close();
  }
}

test('the code is checked, two devices edit together, the server restarts', async () => {
  const a = await open();
  const b = await open();
  await tab(a.page, 'Altro');
  await says(a.page, 'Non collegato: la pianta e le serate restano su questo dispositivo.');
  await connect(a.page, 'Anna', 'Tablet', '000000');
  await says(a.page, 'Codice di accesso sbagliato.');
  assert.equal(await a.page.getByLabel('Indirizzo del server').inputValue(), server.url);
  assert.equal(await a.page.getByLabel('Codice di accesso').getAttribute('type'), 'password');
  await back(a.page);
  await connect(a.page, 'Anna', 'Tablet');
  await connected(a.page);
  await share(a.page, '31/12');
  const shared = await saved(a.page);
  assert.ok(shared.tables.every((t) => t.id));

  await connect(b.page, 'Marco', 'Telefono');
  await evenings(b.page);
  await b.page.getByRole('heading', { name: 'Sul server' }).waitFor();
  assert.match(await row(b.page, '31/12').textContent(), /salvata .* da Anna/);
  await back(b.page);
  await openShared(b.page, '31/12');
  assert.deepEqual(byId(await saved(b.page)), byId(shared));

  // Each sees the other.
  await people(a.page).filter({ hasText: 'Marco · Telefono' }).filter({ hasText: 'su 31/12' }).waitFor();
  await people(b.page).filter({ hasText: 'Marco · Telefono' }).filter({ hasText: 'tu' }).waitFor();

  // Anna touches a table: Marco sees her name on it and in Altro.
  await mark(a.page, 'Q2');
  await people(b.page).filter({ hasText: 'Anna · Tablet' }).filter({ hasText: 'sta spostando Q2' }).waitFor();
  await tab(b.page, 'Pianta');
  await b.page.locator('svg').getByText('Anna', { exact: true }).waitFor();
  const moved = await at(a.page, 'Q2');
  await a.page.keyboard.press('Shift+ArrowRight');
  await until(b.page, (s, m) => s.tables.find((t) => t.id === m.id)?.x === m.x + 25, moved);

  // Both move different tables at the same time: both moves stay.
  const other = await at(b.page, 'Q5');
  await mark(b.page, 'Q5');
  await Promise.all([a.page.keyboard.press('Shift+ArrowDown'), b.page.keyboard.press('Shift+ArrowDown')]);
  const both = (s, m) =>
    s.tables.find((t) => t.id === m.a.id).y === m.a.y + 25 && s.tables.find((t) => t.id === m.b.id).y === m.b.y + 25;
  await until(a.page, both, { a: moved, b: other });
  await until(b.page, both, { a: moved, b: other });

  // A rule of the plan goes across too.
  await tab(b.page, 'Altro');
  await button(b.page, 'Spazi minimi').click();
  await b.page.getByRole('switch', { name: /^Regole da festa/ }).click();
  await until(a.page, (s) => s.p.party === true);
  await back(b.page);

  // Marco reloads: connected again on the same evening, by himself.
  await b.page.reload();
  await tab(b.page, 'Altro');
  await people(b.page).filter({ hasText: 'tu' }).filter({ hasText: 'su 31/12' }).waitFor();

  // The server restarts: Anna's change waits, then goes through.
  await server.stop();
  await a.page.keyboard.press('Escape');
  await mark(a.page, await labelOf(a.page, moved.id));
  await a.page.keyboard.press('Shift+ArrowLeft');
  await tab(a.page, 'Altro');
  await says(a.page, /Server non raggiungibile|interrotto/);
  // Who else is there is not known: only this device is listed.
  await people(a.page).filter({ hasText: 'Marco' }).waitFor({ state: 'detached' });
  server = await startServer(build, server.addr);
  await until(b.page, (s, m) => s.tables.find((t) => t.id === m.id)?.x === m.x, moved);
  await connected(a.page);

  // Replacing and deleting on the server ask first.
  await share(b.page, 'altra');
  await b.page.locator('.open-edit').click();
  const card = b.page.getByRole('form', { name: 'Serata aperta' });
  await card.getByRole('textbox', { name: 'Nome' }).fill('31/12');
  await card.getByRole('button', { name: 'Salva' }).click();
  const replace = dialog(b.page, 'Esiste già la serata «31/12» sul server.');
  await replace.getByText('Sostituirla per tutti con questa pianta?').waitFor();
  await replace.getByRole('button', { name: 'Annulla' }).click();
  await evenings(b.page);
  await row(b.page, 'altra').getByText('aperta', { exact: true }).waitFor();

  await evenings(a.page);
  await a.page.getByRole('button', { name: 'Altre azioni per 31/12' }).focus();
  await a.page.keyboard.press('Enter');
  await button(a.page, 'Elimina').click();
  const remove = dialog(a.page, 'Eliminare la serata «31/12» per tutti i dispositivi?');
  await remove.getByRole('button', { name: 'Elimina' }).click();
  await row(a.page, '31/12').waitFor({ state: 'detached' });
  await back(a.page);
  await connected(a.page);
  await end(a, b);
});

test('the other deletes the table touched here: the panel closes, nothing is touched', async () => {
  const [a, b] = await two('cancellato');
  const gone = await at(a.page, 'Q2');
  await mark(a.page, 'Q2');
  await mark(b.page, 'Q2');
  await b.page.keyboard.press('Delete');
  await until(a.page, (s, t) => !s.tables.some((u) => u.id === t.id), gone);
  await a.page.getByRole('dialog').waitFor({ state: 'detached' });
  await tab(b.page, 'Altro');
  await people(b.page).filter({ hasText: 'Anna' }).filter({ hasNotText: 'sta spostando' }).waitFor();
  await end(a, b);
});

test('the other moves the table being dragged here: the drag ends where the finger is', async () => {
  const [a, b] = await two('trascinato');
  await tab(a.page, 'Pianta');
  const start = await at(a.page, 'Q2');
  const box = await table(a.page, 'Q2').boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await a.page.mouse.move(x, y);
  await a.page.mouse.down();
  await a.page.mouse.move(x + 40, y, { steps: 5 });
  await until(a.page, (s, t) => s.tables.find((u) => u.id === t.id).x !== t.x, start);
  const local = (await saved(a.page)).tables.find((t) => t.id === start.id);

  await mark(b.page, 'Q2');
  await b.page.keyboard.press('Shift+ArrowDown');
  await until(b.page, (s, t) => s.tables.find((u) => u.id === t.id).y === t.y + 25, start);
  await a.page.waitForTimeout(500);
  const during = byId(await saved(a.page))[start.id];
  assert.deepEqual([during.x, during.y], [local.x, local.y], 'it stays under the finger');
  assert.equal((await onServer('trascinato')).t[start.id].x, start.x, 'nothing is sent during the drag');

  await a.page.mouse.up();
  await until(b.page, (s, t) => s.tables.find((u) => u.id === t.id).x === t.x, local);
  assert.deepEqual(byId(await saved(a.page))[start.id], byId(await saved(b.page))[start.id]);
  await end(a, b);
});

test('undo takes back only what was done here', async () => {
  const [a, b] = await two('annulla');
  const mine = await at(a.page, 'Q2');
  const theirs = await at(a.page, 'Q5');
  await mark(a.page, 'Q2');
  await a.page.keyboard.press('Shift+ArrowRight');
  await until(b.page, (s, t) => s.tables.find((u) => u.id === t.id).x === t.x + 25, mine);
  await mark(b.page, 'Q5');
  await b.page.keyboard.press('Delete');
  await until(a.page, (s, t) => !s.tables.some((u) => u.id === t.id), theirs);
  await a.page.keyboard.press('Escape');
  await button(a.page, 'Annulla').click();
  await until(b.page, (s, t) => s.tables.find((u) => u.id === t.id).x === t.x, mine);
  assert.ok(!(theirs.id in (await onServer('annulla')).t), 'the deleted table stays deleted');
  await end(a, b);
});

/** Anna moves a table that does not reach the server, and closes the page. */
async function closeWithUnsent(a, name) {
  const start = await at(a.page, 'Q2');
  await a.page.route('**/api/ops', (r) => r.abort());
  await mark(a.page, 'Q2');
  await a.page.keyboard.press('Shift+ArrowRight');
  await until(a.page, (s, t) => s.tables.find((u) => u.id === t.id).x === t.x + 25, start);
  assert.equal((await onServer(name)).t[start.id].x, start.x);
  await a.page.close();
  return start;
}

async function again(a) {
  const page = await a.context.newPage();
  page.on('pageerror', (e) => a.errors.push(e.message));
  await page.goto(server.url + '/app');
  await tab(page, 'Altro');
  return page;
}

test('changes made without connection survive closing the page and are merged', async () => {
  const [a, b] = await two('sospese');
  const mine = await closeWithUnsent(a, 'sospese');
  const theirs = await at(b.page, 'Q5');
  await mark(b.page, 'Q5');
  await b.page.keyboard.press('Shift+ArrowDown');
  const page = await again(a);
  const merged = (s, m) =>
    s.tables.find((t) => t.id === m.a.id).x === m.a.x + 25 && s.tables.find((t) => t.id === m.b.id).y === m.b.y + 25;
  await until(b.page, merged, { a: mine, b: theirs });
  await until(page, merged, { a: mine, b: theirs });
  await end({ ...a, page }, b);
});

test('the evening was deleted meanwhile: the changes stay here and it is said', async () => {
  const [a, b] = await two('sparita');
  const mine = await closeWithUnsent(a, 'sparita');
  await request('/api/serata?name=sparita', { method: 'DELETE' });
  const page = await again(a);
  await says(
    page,
    'La serata «sparita» è stata eliminata da un altro dispositivo: le modifiche ora restano su questo.',
  );
  assert.equal(byId(await saved(page))[mine.id].x, mine.x + 25);
  await end({ ...a, page }, b);
});

/** The server's x of a table, once it is the expected one or after a while. */
async function serverX(page, name, id, expected) {
  let x;
  for (let i = 0; i < 80; i++) {
    x = (await onServer(name)).t[id]?.x;
    if (x === expected) break;
    await page.waitForTimeout(250);
  }
  return x;
}

/** Moves Q2 of the device to the right while its changes cannot reach the server. */
async function moveUnsent(a, name) {
  const start = await at(a.page, 'Q2');
  await a.page.route('**/api/ops', (r) => r.abort());
  await mark(a.page, 'Q2');
  await a.page.keyboard.press('Shift+ArrowRight');
  await until(a.page, (s, t) => s.tables.find((u) => u.id === t.id).x === t.x + 25, start);
  await a.page.keyboard.press('Escape');
  assert.equal((await onServer(name)).t[start.id].x, start.x);
  return start;
}

const notice = (page, text) => page.locator('.notice p').filter({ hasText: text }).waitFor({ timeout: 30000 });

test('changes waiting for an evening go out although another one is open', async () => {
  const [a, b] = await two('lasciata');
  const mine = await moveUnsent(a, 'lasciata');
  await share(a.page, 'nuova');
  const shown = byId(await saved(a.page));
  await a.page.unroute('**/api/ops');
  await server.stop();
  server = await startServer(build, server.addr);
  assert.equal(await serverX(a.page, 'lasciata', mine.id, mine.x + 25), mine.x + 25);
  await until(b.page, (s, t) => s.tables.find((u) => u.id === t.id).x === t.x + 25, mine);
  assert.deepEqual(byId(await saved(a.page)), shown, 'the screen is not touched');
  await end(a, b);
});

test('what the other changed while a change was waiting is not overwritten, and it is said', async () => {
  const [a, b] = await two('contesa');
  const mine = await moveUnsent(a, 'contesa');
  await mark(b.page, 'Q2');
  await b.page.keyboard.press('Shift+ArrowDown');
  await notice(a.page, /^Q\d+ è stato cambiato da Marco: la tua modifica non è stata inviata$/);
  await a.page.unroute('**/api/ops');
  await until(a.page, (s, t) => s.tables.find((u) => u.id === t.id).y === t.y + 25, mine);
  assert.equal(byId(await saved(a.page))[mine.id].x, mine.x, 'their version is shown');
  const there = (await onServer('contesa')).t[mine.id];
  assert.deepEqual([there.x, there.y], [mine.x, mine.y + 25]);

  // It stays until closed, whatever else is said meanwhile.
  await a.page.waitForTimeout(9000);
  await notice(a.page, /la tua modifica non è stata inviata/);
  const close = button(a.page, 'Chiudi l’avviso');
  const box = await close.boundingBox();
  assert.deepEqual([box.width, box.height], [44, 44]);
  await close.focus();
  await a.page.keyboard.press('Enter');
  await a.page.getByText('la tua modifica non è stata inviata').waitFor({ state: 'detached', timeout: 5000 });
  await end(a, b);
});

test('deleted while the page was closed, nothing waiting: nothing is recorded for it any more', async () => {
  const a = await open();
  await connect(a.page, 'Anna', 'Tablet');
  await share(a.page, 'rifatta');
  const start = await at(a.page, 'Q2');
  const doc = await onServer('rifatta');
  await a.page.close();
  await request('/api/serata?name=rifatta', { method: 'DELETE' });
  const page = await again(a);
  await connected(page);
  await mark(page, 'Q2');
  await page.keyboard.press('Shift+ArrowRight');
  await until(page, (s, t) => s.tables.find((u) => u.id === t.id).x === t.x + 25, start);
  // Someone else makes an evening with the same name.
  await request('/api/serata', { method: 'POST', body: JSON.stringify({ name: 'rifatta', by: 'Marco', doc }) });
  await page.reload();
  await tab(page, 'Altro');
  await connected(page);
  await page.waitForTimeout(1500);
  assert.equal((await onServer('rifatta')).t[start.id].x, start.x);
  await end({ ...a, page });
});

test('leaving or disconnecting with changes not sent asks first', async () => {
  const a = await open();
  await connect(a.page, 'Anna', 'Tablet');
  await share(a.page, 'attesa');
  const mine = await moveUnsent(a, 'attesa');
  await tab(a.page, 'Altro');
  await button(a.page, 'Smetti di modificare insieme').click();
  const one = dialog(a.page, 'Hai una modifica non ancora inviata');
  await one.getByText('Gli altri non la vedranno.').waitFor();
  await one.getByRole('button', { name: 'Annulla' }).click();
  await button(a.page, 'Smetti di modificare insieme').waitFor();

  // Also what waits for an evening no longer open is counted.
  await share(a.page, 'seconda');
  await tab(a.page, 'Pianta');
  await mark(a.page, 'Q2');
  await a.page.keyboard.press('Shift+ArrowRight');
  await a.page.keyboard.press('Escape');
  await tab(a.page, 'Altro');
  await button(a.page, 'Impostazioni collegamento').click();
  await button(a.page, 'Scollega').click();
  await dialog(a.page, 'Hai 2 modifiche non ancora inviate').getByRole('button', { name: 'Scollega' }).click();
  await back(a.page);
  await says(a.page, 'Non collegato: la pianta e le serate restano su questo dispositivo.');

  await a.page.unroute('**/api/ops');
  await connect(a.page, 'Anna', 'Tablet');
  await connected(a.page);
  await a.page.waitForTimeout(1500);
  assert.equal((await onServer('attesa')).t[mine.id].x, mine.x, 'dropped');
  await end(a);
});

test('leaving and disconnecting', async () => {
  const a = await open();
  await connect(a.page, 'Anna', 'Tablet');
  await share(a.page, 'prova');
  // The server has every change: its open evening is always saved.
  await mark(a.page, 'Q2');
  await a.page.keyboard.press('Shift+ArrowRight');
  await evenings(a.page);
  await row(a.page, 'prova').getByText('aperta', { exact: true }).waitFor();
  assert.equal(await button(a.page, 'Ripristina').count(), 0);
  await back(a.page);
  await button(a.page, 'Smetti di modificare insieme').click();
  await connected(a.page);
  await button(a.page, 'Smetti di modificare insieme').waitFor({ state: 'detached' });
  await button(a.page, 'Impostazioni collegamento').click();
  await button(a.page, 'Scollega').click();
  assert.equal(await a.page.getByLabel('Il tuo nome').inputValue(), 'Anna', 'the name is kept, the code is not');
  assert.equal(await a.page.getByLabel('Codice di accesso').inputValue(), '');
  await back(a.page);
  await says(a.page, 'Non collegato: la pianta e le serate restano su questo dispositivo.');
  await end(a);
});

test('with a sheet open on a phone the notice that stays covers no control above it', async () => {
  // Kept on the device, so it is there again without a server.
  const kept = [
    { kind: 'unsent', id: '1', items: [{ name: 'Q2' }, { name: 'Q4' }], by: 'Francesca', evening: '' },
    { kind: 'deleted', id: '2', name: 'Capodanno secondo turno', onScreen: false },
  ];
  for (const viewport of [
    { width: 360, height: 740 },
    { width: 412, height: 892 },
  ]) {
    const a = await openApp(browser, {
      viewport,
      init: [(v) => localStorage.setItem('simSaleServer:notice', v), JSON.stringify(kept)],
    });
    for (const id of await a.page.locator('[data-table]').evaluateAll((l) => l.map((e) => e.dataset.table))) {
      await choose(a.page, id);
      const covered = await a.page.evaluate(() => {
        const notice = document.querySelector('.notice-stays').getBoundingClientRect();
        return [...document.querySelectorAll('.rooms:not(.away), .top-row > *, .panel-head')]
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return r.left < notice.right && r.right > notice.left && r.top < notice.bottom && r.bottom > notice.top;
          })
          .map((e) => e.className);
      });
      assert.deepEqual(covered, [], `${viewport.width}, table ${id}`);
      await a.page.keyboard.press('Escape');
    }
    await end(a);
  }
});

const dot = (page) => page.getByRole('tabpanel', { name: 'Pianta' }).locator('.problem-dot');
const noticed = (page, text) => page.locator('.notice').getByText(text).waitFor({ timeout: 30000 });

test('a notice says the changes will be sent later, and the dot keeps the problem', async () => {
  const own = await startServer(build);
  const a = await openApp(browser, { url: own.url + '/app' });
  await connect(a.page, 'Anna', 'Tablet');
  await share(a.page, 'capsula');
  await tab(a.page, 'Pianta');
  const moves = 3;
  await mark(a.page, 'Q2');
  for (let i = 0; i < moves; i++) await a.page.keyboard.press('Shift+ArrowDown');
  await a.page.keyboard.press('Escape');
  await dot(a.page).and(a.page.locator('.bad')).waitFor();
  const problem = await dot(a.page).getAttribute('aria-label');
  await own.stop();
  await noticed(a.page, 'Non collegato, invio dopo');
  assert.equal(await dot(a.page).getAttribute('aria-label'), problem);
  // Only where the plan is looked at.
  await tab(a.page, 'Prenotazioni');
  assert.equal(await a.page.getByText('Non collegato, invio dopo').count(), 0);
  await tab(a.page, 'Live');
  await noticed(a.page, 'Non collegato, invio dopo');
  // Never over a card, a sheet or a list: it waits, and comes back.
  await tab(a.page, 'Pianta');
  const link = a.page.locator('.notice').getByText('Non collegato, invio dopo');
  for (const viewport of [null, { width: 360, height: 740 }]) {
    if (viewport) await a.page.setViewportSize(viewport);
    await link.waitFor();
    for (const show of [() => choose(a.page, 'Q2'), () => dot(a.page).click()]) {
      await show();
      await a.page.getByRole('dialog').waitFor();
      await link.waitFor({ state: 'hidden' });
      await button(a.page.getByRole('dialog'), 'Chiudi').click();
      await link.waitFor();
    }
  }
  await end(a);
});

test('with the road on, another device arriving leaves the image of the passages', async () => {
  const a = await open();
  await connect(a.page, 'Anna', 'Tablet');
  await share(a.page, 'presenze');
  await tab(a.page, 'Pianta');
  await button(a.page, 'Mostra passaggi e distanze').click();
  const image = a.page.locator('.plan .passages:not(.stale)');
  await image.waitFor();
  await image.evaluate((e) => (window.seen = [e, e.getAttribute('href')]));
  const b = await open();
  await connect(b.page, 'Marco', 'Telefono');
  await openShared(b.page, 'presenze');
  await mark(b.page, 'Q2');
  await a.page.locator('.plan .other').first().waitFor();
  assert.ok(
    await image.evaluate((e) => window.seen[0] === e && window.seen[1] === e.getAttribute('href')),
    'the same image',
  );
  await end(a, b);
});

test('the notice that stays covers no heading with any sheet, and closing it moves the plan once', async () => {
  const kept = [
    { kind: 'unsent', id: '1', items: [{ name: 'Q2' }, { name: 'Q4' }], by: 'Francesca', evening: '' },
    { kind: 'deleted', id: '2', name: 'Capodanno secondo turno', onScreen: false },
  ];
  // Two groups seated at tables too small for them: the dot opens "Controlli".
  const table = (x, p) => ({ x, y: 800, k: 1, h: [1, 1], p });
  const group = (id) => ({ id, n: 'Gruppo ' + id, t: '20:30', p: 12, d: 120, r: '', sh: 'A' });
  const data = { tables: [table(1600, 1), table(2100, 2)], res: [group(1), group(2)], nid: 3 };
  const covered = (page) =>
    page.evaluate(() => {
      const notice = document.querySelector('.notice-stays').getBoundingClientRect();
      const heads = '.rooms:not(.away), .top-row > *, .panel-head, .bookings-title, .bookings-caps';
      return [...document.querySelectorAll(heads)]
        .filter((e) => e.checkVisibility({ checkVisibilityCSS: true }))
        .filter((e) => {
          const r = e.getBoundingClientRect();
          return r.left < notice.right && r.right > notice.left && r.top < notice.bottom && r.bottom > notice.top;
        })
        .map((e) => e.className);
    });
  for (const viewport of [
    { width: 360, height: 740 },
    { width: 412, height: 892 },
  ]) {
    const a = await openApp(browser, {
      viewport,
      device: { hasTouch: true, isMobile: true },
      init: [
        ([d, v]) => {
          localStorage.setItem('simSale2', d);
          localStorage.setItem('simSaleServer:notice', v);
        },
        [JSON.stringify(data), JSON.stringify(kept)],
      ],
    });
    const { page } = a;
    const clear = async (what) => {
      await page.getByRole('dialog').waitFor();
      await page.waitForTimeout(600);
      assert.deepEqual(await covered(page), [], `${viewport.width}, ${what}`);
    };
    await page.getByRole('tabpanel', { name: 'Pianta' }).locator('.problem-dot').click();
    await clear('Controlli');
    // Dragged down and held there.
    const head = await page.locator('.panel-head').boundingBox();
    const finger = await fingers(page);
    const from = { x: head.x + 40, y: head.y + 12 };
    await finger.start(from);
    for (let i = 1; i <= 5; i++) await finger.move({ x: from.x, y: from.y + i * 15 });
    assert.deepEqual(await covered(page), [], `${viewport.width}, Controlli dragged`);
    await finger.end();
    await page.keyboard.press('Escape');
    await tab(page, 'Prenotazioni');
    await button(page, 'Opzioni per disporre').click();
    await clear('options in Prenotazioni');
    await page.keyboard.press('Escape');

    await tab(page, 'Pianta');
    await choose(page, await page.locator('[data-table]').first().getAttribute('data-table'));
    await clear('table');
    await page.evaluate(() => {
      const plan = document.querySelector('.plan > g');
      window.views = new Set();
      new MutationObserver(() => window.views.add(plan.style.transform)).observe(plan, { attributes: true });
    });
    await button(page, 'Chiudi l’avviso').click();
    await page.waitForTimeout(1500);
    const views = await page.evaluate(() => [...window.views]);
    assert.ok(views.length <= 1, `${viewport.width}, moved ${views.length} times: ${views.join(' | ')}`);
    await end(a);
  }
});

test('an evening loading says so once, and "Disponi i tavoli" only waits', async () => {
  const a = await open();
  await connect(a.page, 'Anna', 'Tablet');
  await share(a.page, 'attesa lenta');
  await share(a.page, 'attesa altra');
  let answer;
  await a.page.route(
    (url) => url.pathname === '/api/serata' && url.searchParams.get('name') === 'attesa lenta',
    (route) => (answer = () => route.continue()),
  );
  await evenings(a.page);
  await row(a.page, 'attesa lenta').getByRole('button', { name: 'Apri', exact: true }).click();
  await tab(a.page, 'Pianta');
  await a.page.getByText('Apro la serata…').waitFor();
  assert.equal(await a.page.getByText('Apro la serata…').count(), 1);
  const arrange = button(a.page, 'Disponi i tavoli');
  assert.equal(await arrange.isDisabled(), true);
  answer();
  await a.page.getByText('Apro la serata…').waitFor({ state: 'detached' });
  assert.equal(await arrange.isDisabled(), false);
  await end(a);
});
