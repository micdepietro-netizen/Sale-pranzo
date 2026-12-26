// Altro: the date of the evening and "Nuova serata".
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';
import sharing from './sharing.cjs';

const { launch, openApp } = browserHelpers;
const { PIN, buildServer, startServer } = serverHelpers;
const { back, connect, evenings, share } = sharing;

const PHONE = { viewport: { width: 412, height: 915 }, device: { hasTouch: true, isMobile: true } };
const TABLET = { viewport: { width: 1280, height: 800 }, device: { hasTouch: true, isMobile: true } };

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const table = { x: 1600, y: 800, k: 2, h: [1, 1], p: null };
const party = (id) => ({ id, n: 'Gruppo ' + id, t: '20:30', p: 4, d: 90, r: '', sh: 'A' });
const DATA = {
  name: 'Vigilia',
  opened: 'Vigilia',
  tables: [table],
  zones: [],
  res: [party(1), party(2)],
  sim: { date: '2026-12-24', stock: 30, maxMoves: 2 },
  scen: {
    Vigilia: {
      tables: [table],
      res: [party(1), party(2)],
      zones: [],
      date: '2026-12-24',
      stock: 30,
      maxMoves: 2,
      savedAt: Date.parse('2026-12-24T18:00+01:00'),
    },
    Vecchia: { tables: [], res: [], zones: [], savedAt: Date.parse('2026-12-20T18:40+01:00') },
  },
};

const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
const tab = (page, name) => page.getByRole('tab', { name, exact: true });
const more = (page) => page.getByRole('tabpanel', { name: 'Altro', exact: true });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const rowOf = (page, name) => page.getByRole('listitem').filter({ has: page.getByText(name, { exact: true }) });
const form = (page, name) => page.getByRole('form', { name });
const nameOf = (scope) => scope.getByRole('textbox', { name: 'Nome' });

async function start(options = PHONE, data = DATA) {
  const app = await openApp(browser, {
    ...options,
    web: true,
    init: [(s) => localStorage.getItem('simSale2') ?? localStorage.setItem('simSale2', s), JSON.stringify(data)],
  });
  await app.page.clock.setFixedTime(new Date('2026-12-24T21:10:00+01:00'));
  await tab(app.page, 'Altro').click();
  await more(app.page)
    .getByRole('button', { name: /^Serate salvate/ })
    .click();
  return app;
}

test('the list says the day and the groups; one saved before has no date', async () => {
  const { page, context, errors } = await start();
  await rowOf(page, 'Vigilia').getByText('oggi, gio 24/12 · 2 gruppi').waitFor();
  await rowOf(page, 'Vecchia').getByText('salvata il 20/12 alle 18:40').waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

for (const [device, options] of [
  ['phone', PHONE],
  ['tablet', TABLET],
]) {
  test(`a new evening, taken back by "Annulla" (${device})`, async () => {
    const { page, context, errors } = await start(options);
    await button(page, 'Nuova serata').click();
    const card = form(page, 'Nuova serata');
    assert.equal(await nameOf(card).inputValue(), '24/12');
    await card.getByLabel('Data', { exact: true }).fill('2026-12-31');
    assert.equal(await nameOf(card).inputValue(), '31/12');
    await nameOf(card).fill('Capodanno');
    await card.getByLabel('Data', { exact: true }).fill('2027-01-01');
    assert.equal(await nameOf(card).inputValue(), 'Capodanno');
    await button(card, 'Crea la serata').click();
    await rowOf(page, 'Capodanno').getByText('aperta').waitFor();
    await rowOf(page, 'Capodanno').getByText('ven 1/1 · 0 gruppi').waitFor();
    const s = await state(page);
    assert.deepEqual([s.name, s.tables, s.res], ['Capodanno', [], []]);
    assert.deepEqual([s.sim.date, s.sim.stock, s.sim.maxMoves], ['2027-01-01', 30, 2]);

    await tab(page, 'Pianta').click();
    await button(page, 'Annulla').click();
    const back = await state(page);
    assert.deepEqual([back.name, back.tables.length, back.res.length, back.sim.date], ['Vigilia', 1, 2, '2026-12-24']);
    assert.deepEqual(Object.keys(back.scen).sort(), ['Vecchia', 'Vigilia']);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('what is not saved is asked about before a new evening', async () => {
  // One booking fewer than the saved evening.
  const { page, context, errors } = await start(PHONE, { ...DATA, res: [party(1)] });
  const card = await cardOf(page);
  await card.getByLabel('Data', { exact: true }).fill('2026-12-26');
  await button(card, 'Annulla').click();
  assert.equal((await state(page)).sim.date, '2026-12-24', '"Annulla" of the card changes nothing');
  await button(page, 'Nuova serata').click();
  await button(form(page, 'Nuova serata'), 'Crea la serata').click();
  const question = page.getByRole('dialog', { name: 'Creare la nuova serata?' });
  await button(question, 'Annulla').click();
  assert.equal((await state(page)).res.length, 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the date of the open evening changes; two evenings may share one', async () => {
  const { page, context, errors } = await start();
  await page.getByRole('button', { name: 'Cambia data o nome' }).click();
  const card = form(page, 'Serata aperta');
  await card.getByLabel('Data', { exact: true }).fill('2026-12-26');
  await button(card, 'Salva').click();
  await rowOf(page, 'Vigilia').getByText('sab 26/12 · 2 gruppi').waitFor();
  assert.equal((await state(page)).scen.Vigilia.date, '2026-12-26');
  await tab(page, 'Pianta').click();
  await button(page, 'Annulla').click();
  assert.equal((await state(page)).sim.date, '2026-12-24', '"Annulla" takes back the date');
  await tab(page, 'Altro').click();
  await page.getByRole('button', { name: 'Cambia data o nome' }).click();
  await form(page, 'Serata aperta').getByLabel('Data', { exact: true }).fill('2026-12-26');
  await button(form(page, 'Serata aperta'), 'Salva').click();

  // Also from the list of Altro, and a second evening of that day under another name.
  await button(page, 'Indietro').click();
  await button(more(page), 'Vigilia').click();
  await nameOf(card).fill('Pranzo');
  await button(card, 'Salva').click();
  await rowOf(page, 'Pranzo').getByText('sab 26/12 · 2 gruppi').waitFor();
  await rowOf(page, 'Vigilia').getByText('sab 26/12 · 2 gruppi').waitFor();

  // The copy has no step of the original to take back.
  await tab(page, 'Pianta').click();
  assert.ok(await button(page, 'Annulla').isDisabled());
  assert.deepEqual(errors, []);
  await context.close();
});

test('the whole row opens an evening', async () => {
  const { page, context, errors } = await start();
  // Pressed on the name: the button of the row is over it.
  const box = await rowOf(page, 'Vecchia').getByText('Vecchia', { exact: true }).boundingBox();
  await page.touchscreen.tap(box.x + 5, box.y + box.height / 2);
  await rowOf(page, 'Vecchia').getByText('aperta').waitFor();
  assert.equal((await state(page)).sim.date, undefined);
  assert.deepEqual(errors, []);
  await context.close();
});

test('on the server a new evening leaves the shared one as it was, and its date is listed', async () => {
  const server = await startServer(buildServer());
  const onServer = async (name) => {
    const url = server.url + '/api/serata?name=' + encodeURIComponent(name);
    return (await (await fetch(url, { headers: { 'x-pin': PIN, 'x-format': '2' } })).json()).doc;
  };
  try {
    const { page, context, errors } = await openApp(browser, { url: server.url + '/app' });
    await connect(page, 'Anna', 'Tablet');
    await share(page, 'Vigilia');
    const before = await onServer('Vigilia');

    await evenings(page);
    await button(page, 'Nuova serata').click();
    const card = form(page, 'Nuova serata');
    await card.getByLabel('Data', { exact: true }).fill('2026-12-31');
    await nameOf(card).fill('Capodanno');
    await button(card, 'Crea la serata').click();
    await rowOf(page, 'Capodanno').getByText('aperta').waitFor();
    await rowOf(page, 'Capodanno').getByText('gio 31/12 · 0 gruppi · da Anna').waitFor();
    const made = await onServer('Capodanno');
    assert.deepEqual([made.t, made.r, made.m.date], [{}, {}, '2026-12-31']);
    assert.deepEqual(await onServer('Vigilia'), before);

    // The name of the open one, typed again: asked, then emptied for everyone.
    await button(page, 'Nuova serata').click();
    await nameOf(card).fill('Capodanno');
    await button(card, 'Crea la serata').click();
    await button(page.getByRole('dialog'), 'Sostituisci').click();
    await rowOf(page, 'Capodanno').getByText('aperta').waitFor();
    assert.deepEqual(await onServer('Vigilia'), before);
    await back(page);
    assert.deepEqual(errors, []);
    await context.close();
  } finally {
    await server.stop();
  }
});

const cardOf = async (page) => {
  await page.getByRole('button', { name: 'Cambia data o nome' }).click();
  return form(page, 'Serata aperta');
};

test('a copy with another date leaves the original its date, after the question too', async () => {
  const { page, context, errors } = await start();
  const card = await cardOf(page);
  await card.getByLabel('Data', { exact: true }).fill('2026-12-26');
  await nameOf(card).fill('Vecchia');
  await button(card, 'Salva').click();
  await button(page.getByRole('dialog'), 'Annulla').click();
  assert.equal((await state(page)).sim.date, '2026-12-24', 'nothing changes before the answer');

  await nameOf(card).fill('Pranzo');
  await button(card, 'Salva').click();
  await rowOf(page, 'Pranzo').getByText('aperta').waitFor();
  const s = await state(page);
  assert.deepEqual([s.sim.date, s.scen.Pranzo.date, s.scen.Vigilia.date], ['2026-12-26', '2026-12-26', '2026-12-24']);
  assert.deepEqual(errors, []);
  await context.close();
});

test('on the server too the date of a copy stays in the copy', async () => {
  const server = await startServer(buildServer());
  const onServer = async (name) => {
    const url = server.url + '/api/serata?name=' + encodeURIComponent(name);
    return (await (await fetch(url, { headers: { 'x-pin': PIN, 'x-format': '2' } })).json()).doc;
  };
  try {
    const { page, context, errors } = await openApp(browser, { url: server.url + '/app' });
    await connect(page, 'Anna', 'Tablet');
    await share(page, 'Vigilia');
    const before = await onServer('Vigilia');
    await evenings(page);
    const card = await cardOf(page);
    await card.getByLabel('Data', { exact: true }).fill('2026-12-26');
    await nameOf(card).fill('Pranzo');
    await button(card, 'Salva').click();
    await rowOf(page, 'Pranzo').getByText('aperta').waitFor();
    const copy = await onServer('Pranzo');
    assert.equal(copy.m.date, '2026-12-26');
    assert.deepEqual(copy.t, before.t);
    assert.deepEqual(await onServer('Vigilia'), before);
    assert.deepEqual(errors, []);
    await context.close();
  } finally {
    await server.stop();
  }
});

test('a copy with another date does not take what happened on its day', async () => {
  const marked = structuredClone(DATA);
  for (const part of [marked, marked.scen.Vigilia]) {
    part.res = [{ ...party(1), arr: 1230, left: 1300, sentBy: 2 }, party(2)];
    part.tables = [{ ...table, p: 1, s: 1200, e: 1300, done: true }];
  }
  const { page, context, errors } = await start(PHONE, marked);
  const card = await cardOf(page);
  await card.getByLabel('Data', { exact: true }).fill('2026-12-26');
  await nameOf(card).fill('Pranzo');
  await button(card, 'Salva').click();
  await rowOf(page, 'Pranzo').getByText('aperta').waitFor();
  const s = await state(page);
  for (const copy of [s, s.scen.Pranzo]) {
    const { arr, left, sentBy } = copy.res[0];
    assert.deepEqual([arr, left, sentBy, copy.tables[0].done], [undefined, undefined, undefined, undefined]);
    assert.deepEqual([copy.tables[0].p, copy.tables[0].s, copy.tables[0].e], [1, 1200, 1300]);
  }
  assert.deepEqual([s.scen.Vigilia.res[0].arr, s.scen.Vigilia.tables[0].done], [1230, true]);
  assert.deepEqual(errors, []);
  await context.close();
});

test('in a shared evening "Annulla" gives back a deleted booking and its table', async () => {
  const server = await startServer(buildServer());
  const onServer = async () => {
    const url = server.url + '/api/serata?name=Vigilia';
    return (await (await fetch(url, { headers: { 'x-pin': PIN, 'x-format': '2' } })).json()).doc;
  };
  /** Who is at a table and who is in the list, once the server has `count` bookings. */
  const shared = async (count) => {
    for (let i = 0; i < 100; i++) {
      const doc = await onServer();
      if (Object.keys(doc.r).length === count) {
        const seated = Object.values(doc.t).flatMap((t) => (t.p ? [t.p] : []));
        return [Object.keys(doc.r).sort(), seated.sort((a, b) => a - b)];
      }
      await new Promise((done) => setTimeout(done, 100));
    }
    throw new Error('the server never had ' + count + ' bookings');
  };
  try {
    const { page, context, errors } = await openApp(browser, { url: server.url + '/app' });
    await connect(page, 'Anna', 'Tablet');
    await share(page, 'Vigilia');
    const all = Object.keys((await onServer()).r).length;
    const before = await shared(all);
    assert.ok(before[1].length > 1, 'the sample groups are seated');

    await tab(page, 'Prenotazioni').click();
    const section = page.getByRole('tabpanel', { name: 'Prenotazioni' });
    await section.getByText('Gruppo 1', { exact: true }).click();
    await page.getByRole('button', { name: /^Elimina/ }).click();
    await button(page.getByRole('dialog', { name: 'Eliminare la prenotazione?' }), 'Elimina').click();
    await shared(all - 1);
    await tab(page, 'Pianta').click();
    await button(page, 'Annulla').click();
    assert.deepEqual(await shared(all), before);
    assert.deepEqual(errors, []);
    await context.close();
  } finally {
    await server.stop();
  }
});

test('a copy with another date saves the original first, with what is on screen', async () => {
  const onScreen = structuredClone(DATA);
  onScreen.res = [{ ...party(1), arr: 1230 }, party(2)];
  onScreen.tables = [{ ...table, p: 1, s: 1200, e: 1300, done: true }];
  const { page, context, errors } = await start(PHONE, onScreen);
  const card = await cardOf(page);
  await card.getByLabel('Data', { exact: true }).fill('2026-12-26');
  await nameOf(card).fill('Pranzo');
  await button(card, 'Salva').click();
  await rowOf(page, 'Pranzo').getByText('aperta').waitFor();
  const { scen, res } = await state(page);
  assert.deepEqual(
    [scen.Vigilia.res[0].arr, scen.Vigilia.tables[0].done, scen.Vigilia.date],
    [1230, true, '2026-12-24'],
  );
  assert.equal(res[0].arr, undefined);
  assert.deepEqual(errors, []);
  await context.close();
});
