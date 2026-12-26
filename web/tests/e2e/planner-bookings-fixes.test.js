// The corrections of Prenotazioni, one test for each bug of the review.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import timed from './timed.cjs';
import liveHelpers from './live.cjs';

const { APP, launch, openApp } = browserHelpers;
const { PHONE, TABLET, timedState } = timed;
const { mark } = liveHelpers;

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const panel = (page) => page.getByRole('dialog');
const row = (page, name) =>
  page
    .getByRole('tabpanel', { name: 'Prenotazioni', exact: true })
    .getByRole('listitem')
    .getByRole('button')
    .filter({ has: page.getByText(name, { exact: true }) });
const booking = (id, n, t, p, o) => ({ id, n, t, p, d: 120, r: '', sh: 'A', ...o });
const table = (x, k, p) => ({ id: 'T' + x, x, y: 200, k, h: [1, 1], p });
const close = (page) => button(panel(page), 'Chiudi').click();
const more = (page, times) =>
  (async () => {
    for (let i = 0; i < times; i++) await button(panel(page), 'Una persona in più').click();
  })();
const waitTables = (page, id) =>
  page.waitForFunction((id) => JSON.parse(localStorage.getItem('simSale2')).tables.some((t) => t.p === id), id, {
    timeout: 8000,
  });
const seen = (locator) => locator.waitFor({ timeout: 8000 });

/** The app on Prenotazioni with the sample state changed by `change`. */
async function open(change, { size = PHONE, now, init } = {}) {
  const sample = await timedState(browser);
  const saved = JSON.stringify(change(sample) ?? sample);
  const app = await openApp(browser, {
    ...size,
    web: true,
    init: [(s) => localStorage.getItem('simSale2') || localStorage.setItem('simSale2', s), saved],
    routes: async (page) => {
      if (init) await page.addInitScript(init);
      if (now) await page.clock.install({ time: new Date(now) });
    },
  });
  await app.page.getByRole('tab', { name: 'Prenotazioni', exact: true }).click();
  return app;
}
const finish = async ({ context, errors }) => {
  assert.deepEqual(errors, []);
  await context.close();
};

/** An evening with only these tables and groups, without date unless given. */
const small = (tables, res, sim, more) => (s) => {
  delete s.sim.date;
  return { ...s, tables, res, nid: 9, sim: { ...s.sim, ...sim }, ...more };
};
/** Verdi on the large table and Bassi on the small one: six Bassi need Verdi to move. */
const pair = (t, sim) =>
  small([table(150, 2, 1), table(600, 1, 2)], [booking(1, 'Verdi', t, 2), booking(2, 'Bassi', t, 2)], {
    stock: 3,
    ...sim,
  });

test('bug 34: a booking that no longer fits its table still says so once closed', async () => {
  const app = await open(small([table(150, 1, 1)], [booking(1, 'Verdi', '20:00', 2)], { stock: 1 }));
  const { page } = app;
  await row(page, 'Verdi').click();
  await more(page, 4);
  await seen(panel(page).getByText('il suo tavolo non va più bene'));
  await close(page);
  await seen(row(page, 'Verdi').getByText('il suo tavolo non va più bene'));
  await row(page, 'Verdi').click();
  await seen(panel(page).getByText('il suo tavolo non va più bene'));
  await finish(app);
});

test('bug 35: a minute that passes does not stop "Cambia i tavoli"', async () => {
  const app = await open(pair('22:00', { date: '2026-12-24' }), { now: '2026-12-24T18:00:00+01:00' });
  const { page } = app;
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await row(page, 'Bassi').click();
  await more(page, 4);
  await button(panel(page), 'Vedi chi cambia tavolo').click();
  await page.clock.fastForward(61000);
  await page.waitForTimeout(500);
  await button(panel(page), 'Cambia tavolo').click();
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem('simSale2')).tables.find((t) => t.p === 1)?.x === 600,
    null,
    { timeout: 8000 },
  );
  await finish(app);
});

test('bug 36: "Disponi i tavoli" starts with a booking open that does not fit its table', async () => {
  const app = await open(
    (s) => {
      const out = pair('20:00')(s);
      out.res.push(booking(3, 'Neri', '23:00', 2));
      return out;
    },
    { size: TABLET },
  );
  const { page } = app;
  await row(page, 'Bassi').click();
  await more(page, 4);
  await seen(panel(page).getByText('il suo tavolo non va più bene'));
  await button(page, 'Disponi i tavoli').click();
  await waitTables(page, 3);
  await finish(app);
});

test('bug 37: the panel does not move while the answer is asked again', async () => {
  const app = await open(
    small([table(150, 1, 1)], [booking(1, 'Rossi', '19:30', 4, { d: 60 }), booking(2, 'Bianchi', '19:30', 4)], {
      stock: 1,
    }),
  );
  const { page } = app;
  await row(page, 'Bianchi').click();
  await seen(button(panel(page), '20:50'));
  const watch = () =>
    page.evaluate(() => {
      window.tops = new Set();
      const look = () => {
        const dialog = document.querySelector('[role="dialog"]');
        window.tops.add(Math.round(dialog.getBoundingClientRect().top));
        window.frame = requestAnimationFrame(look);
      };
      look();
    });
  const tops = () => page.evaluate(() => [...window.tops]);
  await watch();
  await button(panel(page), 'Una persona in meno').click();
  await page.waitForTimeout(1200);
  assert.equal((await tops()).length, 1, String(await tops()));
  const name = panel(page).getByRole('textbox', { name: 'Nome' });
  await name.fill('Gialli');
  await name.blur();
  await page.waitForTimeout(100);
  // A name asks nothing: the answer stays on screen.
  assert.equal(await panel(page).getByText('è tutto pieno').isVisible(), true);
  await finish(app);
});

test('bug 39: in the evening a new booking starts from the next half hour, and a past time says so', async () => {
  // Verdi holds the only table there is: the room is in service and has no other.
  const app = await open(
    (s) => ({
      ...s,
      tables: [table(150, 2, 1)],
      res: [booking(1, 'Verdi', '22:00', 2)],
      nid: 9,
      sim: { ...s.sim, stock: 2 },
    }),
    { now: timed.NOW },
  );
  const { page } = app;
  await button(page, 'Aggiungi').click();
  await seen(panel(page).getByText('2 persone alle 21:30'));
  await panel(page).getByLabel('Ora di arrivo').fill('20:30');
  await seen(panel(page).getByText('Le 20:30 sono già passate'));
  assert.equal(await panel(page).getByText('tutto pieno').count(), 0);
  await finish(app);
});

test('in the evening, with no group at a table, a place at a past time is still found', async () => {
  const app = await open(
    (s) => ({ ...s, tables: [], res: [booking(1, 'Verdi', '22:00', 2)], nid: 9, sim: { ...s.sim, stock: 60 } }),
    { now: timed.NOW },
  );
  const { page } = app;
  await button(page, 'Aggiungi').click();
  await panel(page).getByLabel('Ora di arrivo').fill('20:30');
  await seen(panel(page).getByText("C'è posto alle 20:30"));
  await finish(app);
});

test('in service a group added with the tables taken has a table from storage', async () => {
  const sim = { date: '2026-12-24', stock: 60 };
  const app = await open(
    (s) => ({
      ...s,
      tables: [table(150, 2, 1)],
      res: [booking(1, 'Verdi', '21:00', 4)],
      nid: 9,
      sim: { ...s.sim, ...sim },
    }),
    { now: timed.NOW },
  );
  const { page } = app;
  await button(page, 'Aggiungi').click();
  await panel(page).getByLabel('Ora di arrivo').fill('22:00');
  await seen(panel(page).getByText("C'è posto alle 22:00"));
  await finish(app);
});

test('bug 52: opening a booking without a table where there is a place gives it one', async () => {
  const res = [booking(1, 'Rossi', '19:30', 4), booking(2, 'Verdi', '19:30', 4)];
  const app = await open(small([table(150, 2, 2)], res, { stock: 6 }));
  const { page } = app;
  await row(page, 'Rossi').click();
  await seen(panel(page).getByText("C'è posto alle 19:30"));
  await close(page);
  await waitTables(page, 1);
  await finish(app);
});

test('bug 46: no "!" beside "C\'è posto"', async () => {
  const app = await open(
    small([table(150, 2, 1)], [booking(1, 'Verdi', '19:30', 4), booking(2, 'Rossi', '23:00', 4)], { stock: 4 }),
  );
  const { page } = app;
  await row(page, 'Rossi').click();
  await seen(panel(page).getByText("C'è posto alle 23:00"));
  assert.equal(await panel(page).locator('.booking-badge.lost').count(), 0);
  assert.equal(await row(page, 'Rossi').locator('.booking-mark.lost').count(), 0);
  await finish(app);
});

test('bug 47: a group that keeps the name of its table is told where it stays', async () => {
  const app = await open(pair('20:00'));
  const { page } = app;
  await row(page, 'Bassi').click();
  await more(page, 4);
  await button(panel(page), 'Vedi chi cambia tavolo').click();
  // Drawn once, and said in words to who does not see it.
  const verdi = panel(page).getByRole('listitem').filter({ hasText: 'Verdi' });
  assert.deepEqual(await verdi.locator('i').allInnerTexts(), ['S1']);
  assert.equal(await verdi.locator('.sr-only').innerText(), 'resta a S1, disposto diversamente');
  await finish(app);
});

/** The answers of the engine arrive late. */
const slow = () => {
  const Real = window.Worker;
  window.Worker = function (url) {
    const real = new Real(url);
    const worker = {
      postMessage: (m) => real.postMessage(m),
      terminate: () => real.terminate(),
    };
    real.onmessage = (e) => setTimeout(() => worker.onmessage?.({ data: e.data }), e.data.type === 'fit' ? 2500 : 0);
    return worker;
  };
};

test('bug 48: a slow save does not end in another evening', async () => {
  const app = await open(
    (s) => {
      const out = small([], [booking(1, 'Rossi', '19:30', 4)], { stock: 4 })(s);
      const other = { tables: [], res: [booking(1, 'Altri', '19:30', 4)], zones: [], stock: 4, savedAt: 1 };
      return { ...out, name: 'Uno', scen: { Altra: other } };
    },
    { init: slow },
  );
  const { page } = app;
  await row(page, 'Rossi').click();
  await button(panel(page), 'Una persona in meno').click();
  await close(page);
  await page.getByRole('tab', { name: 'Altro', exact: true }).click();
  await page.getByRole('button', { name: /^Serate salvate/ }).click();
  await page
    .getByRole('listitem')
    .filter({ has: page.getByText('Altra', { exact: true }) })
    .getByRole('button', { name: 'Apri', exact: true })
    .click();
  await page.locator('dialog.confirm button[value="yes"]').click();
  await page.waitForTimeout(6000);
  const now = await state(page);
  assert.deepEqual([now.res[0].n, now.tables.length], ['Altri', 0]);
  await finish(app);
});

test('bug 35: who has sat down meanwhile is not moved, and it is said', async () => {
  const app = await open(pair('22:00', { date: '2026-12-24' }), { now: '2026-12-24T18:00:00+01:00' });
  const { page } = app;
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await row(page, 'Bassi').click();
  await more(page, 4);
  await button(panel(page), 'Vedi chi cambia tavolo').click();
  // Verdi are at their table by the clock now.
  await page.clock.fastForward('04:05:00');
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await page.waitForTimeout(500);
  await button(panel(page), 'Cambia tavolo').click();
  await seen(page.getByText('Verdi, Bassi si sono seduti, ricalcolo'));
  assert.equal((await state(page)).tables.find((t) => t.p === 1).x, 150);
  await finish(app);
});

test('bug 71: in an evening not yet arranged, looking at a booking creates nothing', async () => {
  const app = await open(small([], [booking(1, 'Rossi', '19:30', 4)], { stock: 4 }));
  const { page } = app;
  await row(page, 'Rossi').click();
  await seen(panel(page).getByText("C'è posto alle 19:30"));
  await close(page);
  await page.waitForTimeout(1000);
  assert.deepEqual((await state(page)).tables, []);
  await row(page, 'Rossi').click();
  await button(panel(page), 'Durata più lunga').click();
  await seen(panel(page).getByText("C'è posto alle 19:30"));
  await close(page);
  await waitTables(page, 1);
  await finish(app);
});

test('bug 70: the mark of a table that no longer serves is back after a reload', async () => {
  // Served, not a file: Chromium may lose the storage of a file page reloaded at once.
  const sample = await timedState(browser);
  const saved = small([table(150, 1, 1)], [booking(1, 'Verdi', '20:00', 2)], { stock: 1 })(sample);
  const app = await openApp(browser, {
    ...PHONE,
    url: 'http://tavoli.test/app',
    web: true,
    init: [(v) => localStorage.getItem('simSale2') || localStorage.setItem('simSale2', v), JSON.stringify(saved)],
    routes: (page) => page.route('http://tavoli.test/app', (r) => r.fulfill({ path: APP, contentType: 'text/html' })),
  });
  const { page } = app;
  await page.getByRole('tab', { name: 'Prenotazioni', exact: true }).click();
  await row(page, 'Verdi').click();
  await more(page, 4);
  await seen(panel(page).getByText('il suo tavolo non va più bene'));
  await close(page);
  await page.reload();
  await page.getByRole('tab', { name: 'Prenotazioni', exact: true }).click();
  await seen(row(page, 'Verdi').getByText('il suo tavolo non va più bene'));
  await finish(app);
});

for (const size of [PHONE, TABLET]) {
  test(`bug 72: nothing moves under the finger when the answer comes, ${size.viewport.width} px`, async () => {
    const app = await open(small([table(150, 2, 1)], [booking(1, 'Verdi', '20:00', 2)], { stock: 2 }), { size });
    const { page } = app;
    await row(page, 'Verdi').click();
    const persone = button(panel(page), 'Una persona in più');
    const durata = button(panel(page), 'Durata più lunga');
    const boxes = async () => [await persone.boundingBox(), await durata.boundingBox()];
    await page.waitForTimeout(600);
    const at = await boxes();
    await persone.click();
    await seen(panel(page).getByText("C'è posto alle 20:00"));
    assert.deepEqual(await persone.boundingBox(), at[0]);
    // Opened again, so that the answer comes for the first time while held.
    await close(page);
    await row(page, 'Verdi').click();
    await page.waitForTimeout(600);
    const still = await boxes();
    await persone.hover();
    await page.mouse.down();
    for (const least of [6, 9, 12]) {
      await page.waitForFunction((n) => JSON.parse(localStorage.getItem('simSale2')).res[0].p >= n, least);
      assert.deepEqual(await boxes(), still);
    }
    await page.mouse.up();
    await seen(panel(page).getByText('il suo tavolo non va più bene'));
    await page.waitForTimeout(1500);
    assert.deepEqual(await persone.boundingBox(), still[0]);
    await finish(app);
  });
}

test('the sheet of a booking without a table opens with room for the answer: nothing scrolls nor moves', async () => {
  const size = { ...PHONE, viewport: { width: 412, height: 880 } };
  const app = await open(small([], [booking(1, 'Verdi', '20:00', 2)], { stock: 2 }), { size });
  const { page } = app;
  const body = panel(page).locator('.panel-body');
  const hidden = () => body.evaluate((e) => e.scrollHeight - e.clientHeight);
  for (const add of [false, true]) {
    if (add) await button(page, 'Aggiungi').click();
    else await row(page, 'Verdi').click();
    const durata = button(panel(page), 'Durata più lunga');
    const at = await durata.boundingBox();
    await seen(panel(page).getByText("C'è posto alle"));
    assert.deepEqual(await durata.boundingBox(), at);
    assert.equal(await hidden(), 0);
    await close(page);
  }
  await finish(app);
});

test('opening a group that never came, its time over, brings no table from storage', async () => {
  const res = [booking(1, 'Verdi', '20:30', 2), booking(2, 'Bassi', '19:30', 4, { d: 90 })];
  const app = await open(small([table(150, 1, 1)], res, { date: '2026-12-24', stock: 60 }), { now: timed.NOW });
  const { page } = app;
  const before = (await state(page)).tables;
  await row(page, 'Bassi').click();
  await seen(panel(page).getByText('Le 19:30 sono già passate'));
  await close(page);
  await page.waitForTimeout(1500);
  assert.deepEqual((await state(page)).tables, before);
  await finish(app);
});

/** A couple at its table and six still without one, who asked to be divided on two. */
const divided = () =>
  small([table(150, 1, 1)], [booking(1, 'Verdi', '21:00', 2), booking(2, 'Bassi', '22:00', 6, { tv: 2 })], {
    date: '2026-12-24',
    stock: 60,
  });
const tablesOf = async (page, id) => (await state(page)).tables.filter((t) => t.p === id).length;

test('in service a group that asked to be divided has both tables from storage, in Prenotazioni', async () => {
  const app = await open(divided(), { now: timed.NOW });
  const { page } = app;
  await row(page, 'Bassi').click();
  await seen(panel(page).getByText("C'è posto alle 22:00"));
  await close(page);
  await waitTables(page, 2);
  assert.equal(await tablesOf(page, 2), 2);
  await finish(app);
});

test('in service "Disponi" gives a group that asked to be divided both its tables', async () => {
  const app = await open(divided(), { now: timed.NOW, size: TABLET });
  const { page } = app;
  await button(page, 'Disponi i tavoli').click();
  await waitTables(page, 2);
  assert.equal(await tablesOf(page, 2), 2);
  await finish(app);
});

test('in service a group late takes at once the table another group has left, also once arrived', async () => {
  const res = [
    booking(1, 'Verdi', '21:00', 4),
    booking(2, 'Gialli', '19:30', 4, { arr: 1170, left: 1245 }),
    booking(3, 'Bassi', '21:00', 4),
  ];
  const app = await open(small([table(150, 2, 1), table(600, 2, 2)], res, { date: '2026-12-24', stock: 60 }), {
    now: timed.NOW,
  });
  const { page } = app;
  await row(page, 'Bassi').click();
  await seen(panel(page).getByText("C'è posto alle 21:00"));
  await close(page);
  await waitTables(page, 3);
  const given = async () => (await state(page)).tables.filter((t) => t.p === 3).map((t) => [t.x, t.y, t.s]);
  const before = await given();
  // From when the table is ready again, 21:05.
  assert.deepEqual(before, [[600, 200, 1265]]);
  await page.getByRole('tab', { name: 'Pianta', exact: true }).click();
  // Time for the check of the whole evening, which runs off the drawing.
  await page.waitForTimeout(1500);
  assert.doesNotMatch(await page.locator('#section-plan .evening-name').innerText(), /non pronto|problemi/);
  await mark(page, 'Bassi', 'Arrivato');
  assert.deepEqual(await given(), before);
  assert.equal(await page.getByText('non è pronto').count(), 0);
  await finish(app);
});
