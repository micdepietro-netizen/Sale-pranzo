// Due persone modificano la stessa serata da due dispositivi, attraverso il
// server vero: collegamento, codice, serata condivisa, modifiche nei due
// sensi, chi ha selezionato cosa, server spento e riacceso, serata eliminata.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';

const { launch, openApp } = browserHelpers;
const { PIN, buildServer, startServer } = serverHelpers;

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

const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
const byId = (tables) => Object.fromEntries(tables.map((t) => [t.id, t]));
const status = (page) => page.textContent('#srvSt');

/** Seleziona con un clic il tavolo i della pianta e ne restituisce l'id. */
async function selectTable(page, i) {
  await page
    .locator(`#plan g[data-i="${i}"] rect`)
    .first()
    .click({ position: { x: 20, y: 20 } });
  const selected = await page.evaluate(() =>
    [...document.querySelectorAll('#plan g[data-i]')].findIndex((g) =>
      /var\(--acc\)/.test(g.querySelector('rect').getAttribute('style')),
    ),
  );
  assert.equal(selected, i, 'the table is selected');
  return (await saved(page)).tables[i].id;
}

async function connect(page, name, device, pin = PIN) {
  await page.fill('#srvName', name);
  await page.fill('#srvDev', device);
  await page.fill('#srvPin', pin);
  await page.click('#srvConnect');
}

/** Aspetta che la condizione sui dati salvati della pagina sia vera. */
async function until(page, check, args) {
  await page.waitForFunction(
    ([fn, a]) => new Function('s', 'a', 'return (' + fn + ')(s, a)')(JSON.parse(localStorage.getItem('simSale2')), a),
    [check.toString(), args],
    { timeout: 20000 },
  );
}

test('two devices edit the same evening together', async () => {
  const a = await openApp(browser, { url: server.url + '/app' });
  const b = await openApp(browser, { url: server.url + '/app' });
  a.page.on('dialog', (d) => d.accept());

  // The address comes from the page; a wrong code is refused.
  assert.equal(await a.page.inputValue('#srvAddr'), server.url);
  await connect(a.page, 'Anna', 'Tablet', '000000');
  await a.page.waitForFunction(() => document.getElementById('srvSt').textContent === 'Codice di accesso sbagliato.');
  await connect(a.page, 'Anna', 'Tablet');
  await a.page.waitForFunction(() => /Collegato al server/.test(document.getElementById('srvSt').textContent));
  assert.match(await a.page.textContent('#syncSt'), /serate del server/);

  // Anna shares her plan as «31/12».
  await a.page.fill('#scName', '31/12');
  await a.page.click('#scSave');
  await a.page.waitForFunction(() => /Serata aperta: «31\/12»/.test(document.getElementById('srvSt').textContent));
  const shared = await saved(a.page);
  assert.ok(
    shared.tables.every((t) => t.id),
    'every table has an id',
  );

  // Marco connects and opens it: same tables.
  await connect(b.page, 'Marco', 'Telefono');
  await b.page.waitForFunction(() => [...document.querySelectorAll('#scList option')].some((o) => o.value === '31/12'));
  assert.match(await b.page.textContent('#scList'), /31\/12 · salvata il .* da Anna/);
  await b.page.selectOption('#scList', '31/12');
  await b.page.click('#scLoad');
  await b.page.waitForFunction(() => /Serata aperta: «31\/12»/.test(document.getElementById('srvSt').textContent));
  assert.deepEqual(byId((await saved(b.page)).tables), byId(shared.tables));

  // Each sees the other in the list.
  await a.page.waitForFunction(() => /Marco · Telefono · 31\/12/.test(document.getElementById('who').textContent));
  await b.page.waitForFunction(() =>
    /Anna · Tablet \(tu\)|Anna · Tablet · 31\/12/.test(document.getElementById('who').textContent),
  );

  // Anna selects a table: Marco sees her name on it. Then she moves it.
  const id = await selectTable(a.page, 0);
  await b.page.waitForFunction(() => document.querySelector('#plan .other text')?.textContent === 'Anna');
  const x0 = byId((await saved(a.page)).tables)[id].x;
  await a.page.focus('#plan');
  await a.page.keyboard.press('Shift+ArrowRight');
  await until(b.page, (s, a) => s.tables.find((t) => t.id === a.id)?.x === a.x, { id, x: x0 + 25 });

  // Marco adds a reservation: it appears at the top of Anna's list.
  await b.page.click('#addRes');
  await b.page.fill('#rn0', 'Ospiti di Marco');
  await b.page.press('#rn0', 'Tab');
  await a.page.waitForFunction(() => document.getElementById('rn0')?.value === 'Ospiti di Marco');

  // Both move different tables at the same time: both moves stay everywhere.
  const otherIndex = (await saved(b.page)).tables.findIndex((t) => t.id !== id);
  const other = await selectTable(b.page, otherIndex);
  await b.page.focus('#plan');
  await Promise.all([a.page.keyboard.press('Shift+ArrowDown'), b.page.keyboard.press('Shift+ArrowDown')]);
  const sameEverywhere = async () => {
    const [ta, tb] = [byId((await saved(a.page)).tables), byId((await saved(b.page)).tables)];
    return JSON.stringify(ta) === JSON.stringify(tb) ? ta : null;
  };
  let both;
  for (let i = 0; i < 50 && !(both = await sameEverywhere()); i++) await a.page.waitForTimeout(100);
  assert.ok(both, 'the two devices agree');
  assert.equal(both[id].y, byId(shared.tables)[id].y + 25);
  assert.equal(both[other].y, byId(shared.tables)[other].y + 25);

  // Marco opens the doors: Anna's plan follows.
  await b.page.check('#p-doors');
  await a.page.waitForFunction(() => document.getElementById('p-doors').checked);

  // Marco reloads: connected again on the same evening, by himself.
  await b.page.reload();
  await b.page.waitForFunction(() => /Serata aperta: «31\/12»/.test(document.getElementById('srvSt').textContent));
  assert.equal(await b.page.isChecked('#p-doors'), true);

  // The server restarts: Anna's change waits, then goes through; nothing is lost.
  await server.stop();
  await a.page.keyboard.press('Shift+ArrowLeft');
  await a.page.waitForFunction(() =>
    /Server non raggiungibile|interrotto/.test(document.getElementById('srvSt').textContent),
  );
  server = await startServer(build, server.addr);
  await until(b.page, (s, a) => s.tables.find((t) => t.id === a.id)?.x === a.x, { id, x: x0 });
  await a.page.waitForFunction(() => /Serata aperta/.test(document.getElementById('srvSt').textContent), null, {
    timeout: 20000,
  });

  // Anna deletes the evening: Marco is told, and keeps his plan.
  await a.page.selectOption('#scList', '31/12');
  await a.page.click('#scDel');
  await b.page.waitForFunction(() =>
    /eliminata da un altro dispositivo/.test(document.getElementById('srvSt').textContent),
  );
  assert.match(await status(a.page), /^Collegato al server/, 'whoever deletes it is not told it was deleted elsewhere');
  assert.ok((await saved(b.page)).tables.length > 0);
  await b.page.waitForFunction(() => document.getElementById('scList').textContent === 'Nessuna');

  // Leaving and disconnecting.
  await a.page.fill('#scName', 'prova');
  await a.page.click('#scSave');
  await a.page.waitForFunction(() => !document.getElementById('srvLeave').classList.contains('hide'));
  await b.page.selectOption('#scList', 'prova');
  await b.page.click('#scLoad');
  await b.page.waitForFunction(() => /^Serata aperta: «prova»/.test(document.getElementById('srvSt').textContent));
  await a.page.click('#srvLeave');
  assert.match(await status(a.page), /Collegato al server/);
  await a.page.click('#srvOff');
  assert.match(await status(a.page), /Non collegato/);
  assert.equal(await a.page.inputValue('#srvName'), 'Anna', 'the name is kept, the code is not');
  assert.equal(await a.page.inputValue('#srvPin'), '');
  assert.deepEqual(a.errors, []);
  assert.deepEqual(b.errors, []);
  await a.context.close();
  await b.context.close();
});
