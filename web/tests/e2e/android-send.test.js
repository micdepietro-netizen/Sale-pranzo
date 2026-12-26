// The app copy with changes not sent yet: the next start sends them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';
import sharing from './sharing.cjs';
import { browser, build, calls, newBridge, onServer, refusing, server, useServer } from './android.kit.mjs';

const { openApp } = browserHelpers;
const { PIN, startServer } = serverHelpers;
const { at, button, mark, connected, says, share, tab, until } = sharing;

useServer();

const SENDING = 'Invio le modifiche rimaste…';

const wentOn = (page) =>
  page.waitForFunction(() => window.__calls.some(([n]) => n === 'reloadFromServer'), null, { timeout: 20000 });

const stayed = async (page) => assert.ok(!(await calls(page)).some(([n]) => n === 'reloadFromServer'));

/**
 * The app's copy with one change to Q2 of the shared evening not sent: the
 * server is stopped and the app closed. Returns what opens it at the next start.
 */
async function leftWaiting(name, client) {
  const spare = await startServer(build);
  const stored = { device: 'Telefono', name: 'Marco', server: spare.url, pin: PIN, client };
  const { page, context, errors } = await openApp(browser, { init: [newBridge, stored], allow: spare.url });
  await tab(page, 'Altro');
  await connected(page);
  await share(page, name);
  const start = await at(page, 'Q2');
  assert.deepEqual(await calls(page), [['waitingChanges', false]]);
  await spare.stop();
  await tab(page, 'Altro');
  await says(page, /riprovo/);
  await mark(page, 'Q2');
  await page.keyboard.press('Shift+ArrowRight');
  await until(page, (s, t) => s.tables.find((u) => u.id === t.id).x === t.x + 25, start);
  assert.deepEqual(await calls(page), [
    ['waitingChanges', false],
    ['waitingChanges', true],
  ]);
  const url = page.url();
  await page.goto('about:blank');
  const atStart = async () => page.goto(url + '#send', { waitUntil: 'domcontentloaded' });
  return { page, context, errors, spare, start, atStart };
}

test('changes left in the copy: the next start sends them, then goes on to the server', async () => {
  const left = await leftWaiting('rimaste', 'phone4');
  const { page, context, errors, start, atStart } = left;
  const spare = await startServer(build, left.spare.addr);
  // Slow enough for the line to be read.
  await page.route('**/api/ops', (r) => setTimeout(() => r.continue(), 1000));
  await atStart();
  await page.getByText(SENDING).waitFor();
  await wentOn(page);
  assert.equal((await onServer(spare, 'rimaste')).t[start.id].x, start.x + 25);
  // The app is told before it is asked to go on.
  assert.deepEqual(await calls(page), [['waitingChanges', true], ['waitingChanges', false], ['reloadFromServer']]);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a change that cannot be sent: going on waits until its notice is closed', async () => {
  const left = await leftWaiting('conflitto', 'phone5');
  const { page, context, errors, start, atStart } = left;
  const spare = await startServer(build, left.spare.addr);
  const there = (await onServer(spare, 'conflitto')).t[start.id];
  await fetch(spare.url + '/api/ops', {
    method: 'POST',
    headers: { 'x-pin': PIN, 'x-format': '2', 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'conflitto',
      client: 'other',
      by: 'Anna',
      ops: [{ k: 't', id: start.id, v: { ...there, x: there.x - 25 } }],
    }),
  });
  await atStart();
  await says(page, /la tua modifica non è stata inviata/);
  await page.waitForTimeout(1500);
  await stayed(page);
  assert.equal(await page.getByText(SENDING).count(), 0);
  await button(page, 'Chiudi l’avviso').click();
  await wentOn(page);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

/** A change of Anna's on the server to the table that waits here: it cannot be sent. */
async function changedByAnother(spare, name, id) {
  const there = (await onServer(spare, name)).t[id];
  await fetch(spare.url + '/api/ops', {
    method: 'POST',
    headers: { 'x-pin': PIN, 'x-format': '2', 'content-type': 'application/json' },
    body: JSON.stringify({
      name,
      client: 'other',
      by: 'Anna',
      ops: [{ k: 't', id, v: { ...there, x: there.x - 25 } }],
    }),
  });
}

test('a control touched in the copy while it sends: the app stays there', async () => {
  const left = await leftWaiting('usata', 'phone9');
  const { page, context, errors, start, atStart } = left;
  const spare = await startServer(build, left.spare.addr);
  await page.route('**/api/ops', (r) => setTimeout(() => r.continue(), 1000));
  await atStart();
  await page.getByText(SENDING).waitFor();
  await tab(page, 'Altro');
  await page.getByText(SENDING).waitFor({ state: 'detached', timeout: 20000 });
  await page.waitForFunction(() => window.__calls.some((c) => c[1] === false));
  await page.waitForTimeout(1000);
  await stayed(page);
  assert.equal((await onServer(spare, 'usata')).t[start.id].x, start.x + 25);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a change made in the copy: closing the notice does not take the app away', async () => {
  const left = await leftWaiting('lavorata', 'phone10');
  const { page, context, errors, start, atStart } = left;
  const spare = await startServer(build, left.spare.addr);
  await changedByAnother(spare, 'lavorata', start.id);
  await atStart();
  await says(page, /la tua modifica non è stata inviata/);
  // With the keys alone, as with a keyboard at a tablet.
  // Marked by a click: a card would leave the plan out of reach of the keys.
  await page.locator(`[data-table="Q2"]`).click({ force: true });
  await page.locator(`[data-table="Q2"]`).focus();
  await page.keyboard.press('Shift+ArrowRight');
  await button(page, 'Chiudi l’avviso').click();
  await page.waitForTimeout(1500);
  await stayed(page);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a click with no touch before it, as TalkBack makes, is work too', async () => {
  const left = await leftWaiting('talkback', 'phone13');
  const { page, context, errors, start, atStart } = left;
  const spare = await startServer(build, left.spare.addr);
  await changedByAnother(spare, 'talkback', start.id);
  await atStart();
  await says(page, /la tua modifica non è stata inviata/);
  await page.getByRole('tab', { name: 'Altro', exact: true }).evaluate((e) => e.click());
  await button(page, 'Chiudi l’avviso').evaluate((e) => e.click());
  await page.waitForTimeout(1500);
  await stayed(page);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a touch on the empty floor is not work: closing the notice goes on', async () => {
  const left = await leftWaiting('sfiorata', 'phone11');
  const { page, context, errors, start, atStart } = left;
  const spare = await startServer(build, left.spare.addr);
  await changedByAnother(spare, 'sfiorata', start.id);
  await atStart();
  await says(page, /la tua modifica non è stata inviata/);
  const floor = await page.evaluate(() => {
    const plan = document.querySelector('svg.plan') ?? document.querySelector('.plan svg');
    for (let y = innerHeight / 2; y < innerHeight; y += 23) {
      for (let x = 40; x < innerWidth - 40; x += 23) {
        const hit = document.elementFromPoint(x, y);
        if (plan.contains(hit) && !hit.closest('[data-table], [data-zone], .zone, [role="button"]')) return { x, y };
      }
    }
    return null;
  });
  await page.mouse.click(floor.x, floor.y);
  await button(page, 'Chiudi l’avviso').click();
  await wentOn(page);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

test('changes left and no server: the copy stays, usable, and does not go on later', async () => {
  const left = await leftWaiting('senza', 'phone6');
  const { page, context, errors, atStart } = left;
  await atStart();
  await tab(page, 'Altro');
  await says(page, /riprovo tra poco/);
  await page.getByText(SENDING).waitFor({ state: 'detached' });
  await button(page, 'Usa la versione del server').waitFor();
  const spare = await startServer(build, left.spare.addr);
  await connected(page);
  await page.waitForFunction(() => window.__calls.at(-1)[1] === false);
  await page.waitForTimeout(1000);
  await stayed(page);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

test('changes left and nothing goes out for ten seconds: the copy stays', async () => {
  const left = await leftWaiting('ferma', 'phone7');
  const { page, context, errors, atStart } = left;
  const spare = await startServer(build, left.spare.addr);
  // The access code has changed meanwhile: the server answers and takes nothing.
  await page.route('**/api/auth', (r) => r.fulfill({ status: 401, json: { error: 'Codice di accesso sbagliato.' } }));
  const from = Date.now();
  await atStart();
  await page.getByText(SENDING).waitFor();
  await page.getByText(SENDING).waitFor({ state: 'detached', timeout: 20000 });
  assert.ok(Date.now() - from >= 9000);
  await stayed(page);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});

test('nothing left to send goes on at once; the page of the server says nothing to the app', async () => {
  const stored = { device: 'Telefono', name: 'Marco', server: server.url, pin: PIN, client: 'phone8' };
  const copy = await openApp(browser, { init: [newBridge, stored], allow: server.url });
  await copy.page.goto(copy.page.url() + '#send');
  await copy.page.reload();
  await wentOn(copy.page);
  const served = await openApp(browser, { url: server.url + '/app', init: [newBridge, stored] });
  await tab(served.page, 'Altro');
  await connected(served.page);
  assert.deepEqual(await calls(served.page), []);
  for (const { errors, context } of [copy, served]) {
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('a change left in the copy is kept while the server refuses it, and arrives with the new version', async () => {
  const left = await leftWaiting('vecchia', 'phone9');
  const { page, context, errors, start, atStart } = left;
  const spare = await startServer(build, left.spare.addr);
  await refusing(page);
  await atStart();
  const message = page.getByRole('dialog', { name: 'Versione non aggiornata' });
  await message.getByRole('button', { name: 'Annulla' }).click();
  // The app stays in its copy, as when the server does not answer.
  // The line of the start goes at once, and the app does not leave its copy.
  await page.getByText(SENDING).waitFor({ state: 'hidden' });
  await page.waitForTimeout(1500);
  await stayed(page);
  await tab(page, 'Altro');
  await says(page, /non accetta più questa versione/);
  // The way out when the update cannot be done.
  await button(page, 'Usa la versione del server').waitFor();
  await button(page, 'Aggiorna l’app').click();
  await message.getByRole('button', { name: 'Aggiorna', exact: true }).click();
  // The dialog answers as it closes, after the click.
  await page.waitForFunction(() => window.__calls.some(([n]) => n === 'updateApp'));
  assert.equal((await onServer(spare, 'vecchia')).t[start.id].x, start.x);
  // The new version: the same storage, a server that accepts it.
  await page.unroute(/\/api\/(?!ping)/);
  await page.goto('about:blank');
  await atStart();
  await wentOn(page);
  assert.equal((await onServer(spare, 'vecchia')).t[start.id].x, start.x + 25);
  await spare.stop();
  assert.deepEqual(errors, []);
  await context.close();
});
