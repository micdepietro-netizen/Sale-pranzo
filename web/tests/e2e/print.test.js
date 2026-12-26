// Print: the view, the file saved inside Claude and the Android app.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import timed from './timed.cjs';

const { giveStock, idle, launch, openApp } = browserHelpers;
const { TABLET, openTimed, timedState } = timed;
let browser;
before(async () => (browser = await launch()));
after(() => browser.close());

const noDialog = () => (window.print = () => (window.__printed = true));
const claude = () => (window.claude = { use: async () => ({ save: async (file) => (window.__file = file) }) });
const stampa = (page) => page.getByRole('button', { name: 'Stampa' });
const title = (page) => page.getByRole('heading', { level: 1, includeHidden: true, name: /Disposizione/ });
const printed = (page) => page.locator('#printView .table:visible');
const sheetText = (page) => page.locator('#printView svg').first().textContent();

/** Changes the saved state and reloads. */
async function restate(page, change, arg) {
  await page.evaluate(
    ([source, a]) => {
      const state = JSON.parse(localStorage.getItem('simSale2'));
      new Function('return ' + source)()(state, a);
      localStorage.setItem('simSale2', JSON.stringify(state));
    },
    [change.toString(), arg],
  );
  await page.reload();
  await idle(page);
}

const rename = (page, name) => restate(page, (s, n) => (s.name = n), name);

/** Two pairs of tables with 10 cm between their chairs. */
const tooClose = (s) => {
  s.tables[1].y = 935;
  s.tables[5].y = 1150;
};

/** 40 tables of one module, many of them too close. */
const forty = (s) => {
  const table = (x, y) => ({ sh: 'I', k: 1, a: 0, h: [1, 1], in: 1, rot: 0, mir: 0, p: null, x, y });
  const grid = (xs, ys) => ys.flatMap((y) => xs.map((x) => table(x, y)));
  s.tables = [
    ...grid([110, 290, 470, 650, 830], [130, 330]),
    ...grid([1050, 1235, 1420, 1605, 1790, 1975, 2160], [140, 360]),
    ...grid([1520, 1740, 1960, 2180], [740, 960, 1180, 1400]),
  ];
};

/** The sheets on paper: A4 landscape less 10 mm each side, at 96 px per inch. */
async function onPaper(page) {
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize({ width: 1047, height: 718 });
}

const pages = async (page) => {
  const pdf = await page.pdf({ preferCSSPageSize: true });
  return pdf.toString('latin1').match(/\/Type\s*\/Page\b/g).length;
};

test('print in the browser fills the print view and empties it afterwards', async () => {
  const { page, context, errors } = await openApp(browser, { init: noDialog });
  await rename(page, 'Prova');
  assert.equal(await title(page).count(), 0);
  await stampa(page).click();
  assert.equal(await page.evaluate(() => window.__printed), true);
  await page.getByText(/Se non si apre la finestra di stampa/).waitFor();
  await page.emulateMedia({ media: 'print' });
  assert.equal((await page.getByRole('heading', { level: 1 }).first().textContent()).trim(), 'Disposizione Prova');
  assert.equal(await page.getByRole('row').count(), 18);
  assert.equal(await printed(page).count(), 17);
  assert.ok((await page.locator('g.print-distances text:visible').count()) > 10);
  // The hidden or printed sheets are not there for the test hooks of the app.
  assert.equal(await page.locator('[data-table]').count(), 17);
  for (const room of ['Saletta', 'Rettangolare', 'Quadrata']) {
    assert.equal(await page.locator('svg text:visible', { hasText: room + ' ·' }).count(), 1, room);
  }
  assert.equal(await stampa(page).count(), 0);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await title(page).waitFor({ state: 'detached' });
  assert.equal(await page.locator('[data-table]').count(), 17);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the printed text is at least 7 pt on A4 landscape', async () => {
  const { page, context } = await openApp(browser, { init: noDialog });
  await stampa(page).click();
  await onPaper(page);
  const smallest = await page.evaluate(() =>
    Math.min(
      ...[...document.querySelectorAll('svg text, svg tspan')]
        .filter((e) => e.getBoundingClientRect().width > 0)
        .map((e) => parseFloat(getComputedStyle(e).fontSize) * e.ownerSVGElement.getScreenCTM().a * 0.75),
    ),
  );
  assert.ok(smallest >= 7, `smallest text: ${smallest.toFixed(1)} pt`);
  await context.close();
});

test('printing in dark theme uses light colors', async () => {
  const colors = [];
  for (const colorScheme of ['light', 'dark']) {
    const { page, context } = await openApp(browser, { init: noDialog, device: { colorScheme } });
    await stampa(page).click();
    await page.emulateMedia({ media: 'print', colorScheme });
    colors.push(
      await page.evaluate(() =>
        ['body', 'h1', 'td', 'svg .floor', 'svg .table .top', 'svg .walls rect', 'svg .table text'].map((s) => {
          const e = [...document.querySelectorAll(s)].find((x) => !x.closest('#app'));
          const c = getComputedStyle(e);
          return [s, c.backgroundColor, c.color, c.fill];
        }),
      ),
    );
    await context.close();
  }
  assert.deepEqual(colors[1], colors[0]);
  assert.equal(colors[1][0][1], 'rgb(255, 255, 255)');
});

test('a touched table does not change the print', async () => {
  const { page, context } = await openApp(browser, { init: noDialog });
  const view = () => page.locator('#printView').innerHTML();
  await stampa(page).click();
  const plain = await view();
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.locator('[data-table="Q2"]').focus();
  await page.keyboard.press('Enter');
  await stampa(page).click();
  assert.equal(await view(), plain);
  await context.close();
});

test('print inside Claude saves a file complete by itself, and says when it cannot', async () => {
  for (const [save, expected] of [
    ['ok', /File salvato/],
    ['declined', /Salvataggio annullato/],
    ['broken', /Qui non posso salvare il file/],
  ]) {
    const init = (mode) => {
      window.claude = {
        use: async () => ({
          save: async (file) => {
            window.__file = file;
            if (mode === 'declined') throw Object.assign(new Error('no'), { code: 'declined' });
            if (mode === 'broken') throw new Error('no');
          },
        }),
      };
    };
    const { page, context, errors } = await openApp(browser, { init: [init, save], device: { colorScheme: 'dark' } });
    await stampa(page).click();
    await page.getByText(expected).waitFor();
    const file = await page.evaluate(() => window.__file);
    assert.equal(file.filename, 'Disposizione 31-12.html');
    assert.match(file.data, /^<!DOCTYPE html>.*<script>addEventListener\('load'.*<\/script><\/body><\/html>$/s);
    assert.doesNotMatch(file.data, /var\(|light-dark\(/);
    assert.equal(await title(page).count(), 0);
    if (save === 'ok') {
      const alone = await context.newPage();
      await alone.setContent(file.data.replace(/<script>.*<\/script>/s, ''));
      assert.equal(await alone.locator('.table').count(), 17);
      assert.equal(await alone.getByRole('row').count(), 18);
      const look = await alone.evaluate(() => {
        const css = (s) => getComputedStyle(document.querySelector(s));
        return {
          floor: css('svg .floor').fill,
          joints: css('svg .joints').fill,
          text: css('svg .table text').textAnchor,
          width: document.querySelector('svg').getBoundingClientRect().width,
          font: document.fonts.check('12px Inter') && [...document.fonts].some((f) => f.family.includes('Inter')),
        };
      });
      assert.notEqual(look.floor, 'rgb(0, 0, 0)');
      assert.equal(look.joints, 'none');
      assert.equal(look.text, 'middle');
      assert.ok(look.width > 600);
      assert.equal(look.font, true);
      // The labels of vertical tables stay turned.
      const unturned = await alone.evaluate(
        () =>
          [...document.querySelectorAll('g[transform]')].filter((g) => getComputedStyle(g).transform === 'none').length,
      );
      assert.ok((await alone.locator('g[transform^="rotate"]').count()) > 0);
      assert.equal(unturned, 0);
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('the Android app keeps the sheets until the page was hidden and shown again', async () => {
  const init = () => (window.AndroidApp = { print: (t) => (window.__androidPrint = t) });
  const { page, context, errors } = await openApp(browser, { init });
  await stampa(page).click();
  assert.equal(await page.evaluate(() => window.__androidPrint), 'Disposizione 31/12');
  // The dialog of the system opens a little later: a stray tap or key must not blank it.
  await page.mouse.click(5, 500);
  await page.keyboard.press('Escape');
  assert.equal(await title(page).count(), 2);
  // Out of sight and out of reach meanwhile.
  assert.equal(await page.locator('#printView').isVisible(), false);
  assert.equal(await page.getByRole('row').count(), 0);
  assert.equal(await page.locator('[data-table]').count(), 17);
  assert.equal(
    await page.evaluate(() => {
      const inside = [...document.querySelectorAll('#printView *')];
      inside.forEach((e) => e.focus?.());
      return inside.includes(document.activeElement);
    }),
    false,
  );
  await stampa(page).click();
  assert.equal(await title(page).count(), 2);
  const show = (state) =>
    page.evaluate((v) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await show('visible');
  assert.equal(await title(page).count(), 2);
  await show('hidden');
  assert.equal(await title(page).count(), 2);
  await show('visible');
  await title(page).waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('distances are printed also with a saved state that had them off', async () => {
  const { page, context } = await openApp(browser, { init: noDialog });
  await restate(page, (s) => (s.p.dims = false));
  await stampa(page).click();
  assert.ok((await page.locator('#printView .print-distances text').count()) > 10);
  await context.close();
});

/** Every number of the printed plan, what it covers, and how many are red. */
function numbers() {
  const rect = (e) => e.getBoundingClientRect();
  const all = (s) => [...document.querySelectorAll('#printView ' + s)];
  const over = (a, b) =>
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
  const pills = all('.print-distances > g').map((g) => ({
    n: g.querySelector('text').textContent,
    short: g.classList.contains('short'),
    box: rect(g.querySelector('rect')),
    text: rect(g.querySelector('text')),
    fill: getComputedStyle(g.querySelector('rect')).fill,
  }));
  const others = [
    ...all('.table .top'),
    ...all('.table .chair'),
    ...all('svg text').filter((e) => !e.closest('.print-distances')),
  ];
  const covered = [];
  pills.forEach((p, i) => {
    // Two numbers side by side read as one: "0" and "0" as "00".
    const b = p.box;
    const wide = { left: b.left - 1.5, right: b.right + 1.5, top: b.top - 1.5, bottom: b.bottom + 1.5 };
    if (pills.slice(i + 1).some((q) => over(wide, q.box))) covered.push(p.n + ' on a number');
    const hit = others.find((e) => over(p.box, rect(e)));
    if (hit) covered.push(`${p.n} on ${hit.getAttribute('class') ?? hit.textContent}`);
  });
  return {
    covered,
    count: pills.length,
    far: pills.filter((p) => !p.short && +p.n > 90).map((p) => p.n),
    short: pills.filter((p) => p.short).map((p) => +p.n),
    // The pill is a background of its own, wider than the digits.
    bare: pills.filter((p) => p.fill === 'none' || p.box.width < p.text.width).length,
  };
}

for (const [evening, change, short] of [
  ['the default evening', () => {}, 0],
  ['an evening with tables too close', tooClose, 2],
  ['40 tables', forty, 20],
]) {
  test('printed distances cover nothing: ' + evening, async () => {
    const { page, context } = await openApp(browser, { init: noDialog });
    await restate(page, change);
    await stampa(page).click();
    await onPaper(page);
    const seen = await page.evaluate(numbers);
    assert.deepEqual(seen.covered, []);
    assert.deepEqual(seen.far, []);
    assert.equal(seen.bare, 0);
    assert.ok(seen.count > 10);
    assert.ok(seen.short.length >= short, `red: ${seen.short}`);
    if (change === tooClose) assert.deepEqual(seen.short, [10, 10]);
    await context.close();
  });
}

test('the printed tables say people over seats', async () => {
  const { page, context } = await openApp(browser, { init: noDialog });
  await stampa(page).click();
  const written = await page
    .locator('#printView .table')
    .evaluateAll((list) => list.map((g) => [...g.querySelectorAll('text')].map((t) => t.textContent).join(' | ')));
  const taken = written.filter((t) => !t.includes('posti'));
  assert.ok(taken.length > 10);
  for (const text of taken) assert.match(text, /\d+\/\d+/, text);
  await context.close();
});

test('tables with a problem are printed red, the others in the color of their room', async () => {
  const { page, context } = await openApp(browser, { init: noDialog, device: { colorScheme: 'dark' } });
  await restate(page, tooClose);
  await stampa(page).click();
  await onPaper(page);
  const fills = await page.locator('#printView .table').evaluateAll((list) =>
    list.map((g) => ({
      bad: g.classList.contains('bad'),
      fill: getComputedStyle(g.querySelector('.top')).fill,
      text: getComputedStyle(g.querySelector('text')).fill,
    })),
  );
  const red = fills.filter((t) => t.fill === 'rgb(196, 38, 58)');
  assert.equal(red.length, 4);
  assert.ok(red.every((t) => t.bad && t.text === 'rgb(255, 255, 255)'));
  assert.ok(fills.every((t) => t.bad === red.includes(t)));
  assert.ok(new Set(fills.filter((t) => !t.bad).map((t) => t.fill)).size > 1);
  await context.close();
});

test('the road view does not change the print, on the sheet or in the saved file', async () => {
  for (const init of [noDialog, claude]) {
    const { page, context } = await openApp(browser, { init });
    /** What one press of Stampa makes: the print view, or the file. */
    const sheet = async () => {
      await stampa(page).click();
      if (init === noDialog) {
        const made = await page.locator('#printView').innerHTML();
        await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
        return made;
      }
      await page.waitForFunction(() => window.__file);
      return page.evaluate(() => {
        const { data } = window.__file;
        delete window.__file;
        return data;
      });
    };
    const plain = await sheet();
    const road = page.getByRole('button', { name: 'Mostra passaggi e distanze' });
    await road.click();
    assert.equal(await road.getAttribute('aria-pressed'), 'true');
    await page.locator('.plan .passages').waitFor({ state: 'attached' });
    await idle(page);
    // Printing builds no image: the passages are of the screen only.
    await page.evaluate(() => {
      window.__images = 0;
      for (const [type, name] of [
        [HTMLCanvasElement, 'toDataURL'],
        [HTMLCanvasElement, 'toBlob'],
        [window.OffscreenCanvas, 'convertToBlob'],
      ]) {
        const made = type.prototype[name];
        type.prototype[name] = function (...args) {
          window.__images++;
          return made.apply(this, args);
        };
      }
    });
    const withRoad = await sheet();
    assert.equal(withRoad, plain);
    assert.doesNotMatch(withRoad, /<image|data:image/);
    assert.equal(await page.evaluate(() => window.__images), 0);
    await context.close();
  }
});

/** A table of one module: chairs on all sides reach 45 cm out of it. */
const at = (x, y, o) => ({ x, y, sh: 'I', k: 1, a: 0, rot: 0, mir: 0, h: [1, 1], in: 1, p: null, ...o });
const only = (s, tables) => ((s.tables = tables), (s.res = []));
const RED = 'rgb(196, 38, 58)';

for (const [kind, tables, red] of [
  ['chairs that touch', [at(1700, 1000), at(1870, 1000)], [0]],
  ['two tables across the opening of the Saletta', [at(842, 250), at(1042, 250)], [0, 0, 30]],
  ['chairs too close to a wall', [at(1512, 1000)], [10]],
  ['chairs too close to a pillar', [at(1100, 440)], [10]],
]) {
  test('a red number on paper: ' + kind, async () => {
    const { page, context } = await openApp(browser, { init: noDialog, device: { colorScheme: 'dark' } });
    await restate(page, only, tables);
    await stampa(page).click();
    await onPaper(page);
    const seen = await page.evaluate(numbers);
    assert.deepEqual(
      seen.short.sort((a, b) => a - b),
      red,
    );
    assert.deepEqual(seen.covered, []);
    const inks = await page
      .locator('#printView .print-distances > g.short')
      .evaluateAll((all) =>
        all.flatMap((g) => [
          getComputedStyle(g.querySelector('text')).fill,
          getComputedStyle(g.querySelector('rect')).stroke,
        ]),
      );
    assert.deepEqual([...new Set(inks)], [RED]);
    const lines = await page
      .locator('#printView .print-distances line.short')
      .evaluateAll((all) => [...new Set(all.map((l) => getComputedStyle(l).stroke))]);
    assert.deepEqual(lines, [RED]);
    await context.close();
  });
}

/** The marks of the problem tables of the plan, and what each one covers. */
function marks() {
  // The app's own plan is in the page too, and is not printed.
  const root = document.querySelector('#printView') ?? document;
  const all = (s) => [...root.querySelectorAll('svg ' + s)];
  const list = all('.alarm');
  const things = all('.table .chair, .table text, .table .lock, .print-distances rect, svg > g > g > text, .zone text');
  return {
    bad: all('.table.bad').length,
    marks: list.map((mark) => {
      const circle = mark.querySelector('circle');
      const c = circle.getBoundingClientRect();
      const [x, y, r] = [c.x + c.width / 2, c.y + c.height / 2, c.width / 2];
      // The ring around it is half outside.
      const reach = r * (1 + 0.75 / 7);
      const near = (e) => {
        const b = e.getBoundingClientRect();
        return (
          b.width &&
          Math.hypot(x - Math.max(b.left, Math.min(x, b.right)), y - Math.max(b.top, Math.min(y, b.bottom))) <
            reach - 0.3
        );
      };
      const covered = things
        .filter((e) => !e.closest('.alarm') && near(e))
        .map((e) => e.getAttribute('class') ?? e.textContent);
      for (const other of list) {
        const o = other.querySelector('circle').getBoundingClientRect();
        if (other !== mark && Math.hypot(x - o.x - o.width / 2, y - o.y - o.height / 2) < 2 * reach)
          covered.push('mark');
      }
      return {
        of: mark.dataset.of,
        text: mark.textContent,
        fill: getComputedStyle(circle).fill,
        // Across, in millimeters on the sheet.
        mm: Math.round(((c.width * 25.4) / 96) * 10) / 10,
        covered,
      };
    }),
  };
}

function marked({ bad, marks }) {
  assert.ok(bad > 0);
  assert.equal(marks.length, bad);
  for (const m of marks) {
    assert.deepEqual(m, { of: m.of, text: '!', fill: RED, mm: m.mm, covered: [] });
    assert.ok(m.mm >= 3.5 && m.mm <= 7, `${m.of}: ${m.mm} mm`);
  }
}

const single = { k: 1, h: [0, 0], lock: 1 };
/** Fixed tables of one module and vertical or bent ones, too close to each other. */
const locked = [
  at(1600, 800, single),
  at(1690, 800, single),
  at(1600, 1100, { rot: 1, k: 3, lock: 1 }),
  at(1650, 1100, { k: 3, sh: 'L', a: 2 }),
];

for (const [evening, change, arg] of [
  ['tables too close', tooClose],
  ['fixed, vertical and bent tables', only, locked],
  ['40 tables', forty],
]) {
  test('the "!" of a problem table is on paper and covers nothing: ' + evening, async () => {
    const { page, context } = await openApp(browser, { init: noDialog, device: { colorScheme: 'dark' } });
    await restate(page, change, arg);
    // The zoom of the screen is not the sheet's.
    await page.mouse.move(600, 400);
    await page.mouse.wheel(0, -600);
    await idle(page);
    await stampa(page).click();
    await onPaper(page);
    marked(await page.evaluate(marks));
    await context.close();
  });

  test('the "!" of a problem table is in the saved file: ' + evening, async () => {
    const { page, context } = await openApp(browser, { init: claude, device: { colorScheme: 'dark' } });
    await restate(page, change, arg);
    await stampa(page).click();
    await page.getByText(/File salvato/).waitFor();
    const alone = await context.newPage();
    await alone.emulateMedia({ media: 'print' });
    await alone.setViewportSize({ width: 1047, height: 718 });
    await alone.setContent((await page.evaluate(() => window.__file.data)).replace(/<script>.*<\/script>/s, ''));
    // The saved file has classes of its own, over the ones of the app.
    marked(await alone.evaluate(marks));
    await context.close();
  });
}

test('a late group is printed red with the "!", unless the sheet is of a time before', async () => {
  const { page, context } = await openTimed(browser, TABLET);
  await page.evaluate(noDialog);
  const red = await page
    .getByRole('tabpanel', { name: 'Pianta' })
    .locator('[data-table="R5"] .top')
    .evaluate((e) => getComputedStyle(e).fill);
  await stampa(page).click();
  await onPaper(page);
  const seen = await page.evaluate(marks);
  marked(seen);
  assert.deepEqual(
    seen.marks.map((m) => m.of),
    ['R5'],
  );
  assert.equal(red, RED);
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize(TABLET.viewport);
  await page.getByRole('tab', { name: 'Serata' }).click();
  await page.getByRole('slider', { name: 'Ora della serata' }).focus();
  await page.keyboard.press('Home');
  await page.getByRole('tab', { name: 'Pianta', exact: true }).click();
  await stampa(page).click();
  await onPaper(page);
  assert.match(await title(page).first().textContent(), /alle 19:30$/);
  assert.deepEqual(await page.evaluate(marks), { bad: 0, marks: [] });
  await context.close();
});

test('the sheet counts one in the singular', async () => {
  const { page, context } = await openApp(browser, { init: noDialog });
  await restate(page, (s) => {
    s.tables = [{ sh: 'I', k: 1, a: 0, h: [1, 0], in: 1, rot: 0, mir: 0, p: 1, pp: 1, x: 130, y: 200 }];
    s.res = [{ ...s.res[0], id: 1, p: 1 }];
    s.tables[0].h = [0, 0];
  });
  await stampa(page).click();
  const head = await page.locator('#printView p').first().textContent();
  assert.match(head, /^1 tavolo · \d+ posti · 1 persona prenotata · Saletta: 1 tavolo, /);
  assert.match(head, /Rettangolare: 0 tavoli, 0 posti/);
  await context.close();
});

test('one seat is a seat', async () => {
  const { page, context } = await openApp(browser, { init: noDialog });
  // A single module against a wall on three sides has one chair.
  await restate(page, (s) => {
    s.tables = [{ sh: 'I', k: 1, a: 0, h: [0, 0], in: 1, rot: 0, mir: 0, p: null, x: 75, y: 75 }];
  });
  await stampa(page).click();
  const head = await page.locator('#printView p').first().textContent();
  assert.match(head, / · 1 posto · /);
  assert.match(head, /Saletta: 1 tavolo, 1 posto ·/);
  await context.close();
});

test('entrances, production area and scale are on paper only', async () => {
  const { page, context } = await openApp(browser, { init: noDialog });
  const only = [
    'ingressoRettangolare',
    'ingressoQuadrata',
    'pizzeria e bar (produzione)',
    '5 m',
    'Misure rilevate in sala',
  ];
  const screen = await page.locator('svg.plan').textContent();
  for (const words of only) assert.ok(!screen.includes(words), words);
  await stampa(page).click();
  const paper = await sheetText(page);
  for (const words of only) assert.ok(paper.includes(words), words);
  assert.ok(!paper.includes('porta chiusa'));
  await context.close();
});

test('printing from the menu of the browser gives the same sheets', async () => {
  const { page, context, errors } = await openApp(browser, { init: noDialog });
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  assert.equal(await title(page).count(), 2);
  assert.equal(await page.locator('#printView .table').count(), 17);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await title(page).waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('a long title still leaves the plan on one page', async () => {
  const { page, context } = await openApp(browser, { init: noDialog });
  await rename(page, 'Capodanno con gli amici di famiglia e i colleghi '.repeat(3).slice(0, 110));
  await stampa(page).click();
  assert.equal(await pages(page), 2);
  await context.close();
});

test('the list of tables breaks between rows and repeats its headings', async () => {
  const { page, context } = await openApp(browser, { init: noDialog });
  await stampa(page).click();
  await onPaper(page);
  const breaks = await page.evaluate(() =>
    ['tr', 'thead'].map((s) => getComputedStyle(document.querySelector('#printView ' + s)).breakInside),
  );
  assert.deepEqual(breaks, ['avoid', 'avoid']);
  await context.close();
});

test('the saved file shares its looks and stays small', async () => {
  const { page, context } = await openApp(browser, { init: claude });
  await restate(page, forty);
  await stampa(page).click();
  await page.getByText(/File salvato/).waitFor();
  const data = await page.evaluate(() => window.__file.data);
  const body = data.slice(data.indexOf('<body>'));
  assert.ok(!body.includes(' style="'));
  assert.ok(body.length < 120_000, `body: ${body.length}`);
  assert.ok(data.length - body.length < 200_000 + data.match(/url\("?data:[^)]*\)/g).join('').length);
  await context.close();
});

test('the saved file shows the problem tables as the sheet does', async () => {
  const { page, context } = await openApp(browser, { init: claude });
  await restate(page, tooClose);
  await stampa(page).click();
  await page.getByText(/File salvato/).waitFor();
  const alone = await context.newPage();
  await alone.setContent((await page.evaluate(() => window.__file.data)).replace(/<script>.*<\/script>/s, ''));
  const looks = await alone
    .locator('.table.bad')
    .first()
    .evaluate((g) => [
      getComputedStyle(g.querySelector('.top')).fill,
      getComputedStyle(g.querySelector('.warning')).strokeOpacity,
    ]);
  assert.deepEqual(looks, ['rgb(196, 38, 58)', '0.32']);
  await context.close();
});

test('a style sheet of another origin does not stop the saved file', async () => {
  const routes = (page) =>
    page.route('http://other.test/x.css', (r) => r.fulfill({ contentType: 'text/css', body: 'i{color:red}' }));
  const { page, context, errors } = await openApp(browser, { init: claude, routes });
  await page.addStyleTag({ url: 'http://other.test/x.css' });
  await stampa(page).click();
  await page.getByText(/File salvato/).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a file that cannot be built is said, and the print view is left empty', async () => {
  const { page, context, errors } = await openApp(browser, { init: claude });
  await page.evaluate(() => {
    document.implementation.createHTMLDocument = () => {
      throw new Error('no');
    };
  });
  await stampa(page).click();
  await page.getByText(/Qui non posso salvare il file/).waitFor();
  assert.equal(await title(page).count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('print is off while the tables are being arranged', async () => {
  const { page, context } = await openApp(browser);
  await giveStock(page);
  await page.evaluate(() => {
    const button = document.querySelector('[aria-label="Stampa"]');
    window.seen = [];
    new MutationObserver(() => window.seen.push(button.disabled)).observe(button, { attributes: true });
  });
  await page.getByRole('button', { name: 'Disponi i tavoli' }).click();
  await idle(page);
  assert.deepEqual(await page.evaluate(() => window.seen), [true, false]);
  await context.close();
});

/** Each table of a plan: what is written on it and how it is drawn. */
const tablesOf = (page, root) =>
  page.locator(root + ' .table').evaluateAll((list) =>
    list
      .map((g) => ({
        text: [...g.querySelectorAll('text')].map((t) => t.textContent).join(' | '),
        look: ['free', 'reset', 'bad'].filter((c) => g.classList.contains(c)).join(' '),
      }))
      .sort((a, b) => a.text.localeCompare(b.text)),
  );

/** Riva gone at 21:05, Greco long before; Rizzo never came. */
async function someGone() {
  const state = await timedState(browser);
  const mark = (n, marks) =>
    Object.assign(
      state.res.find((r) => r.n === n),
      marks,
    );
  mark('Riva', { arr: 1170, left: 1265 });
  mark('Greco', { arr: 1170, left: 1200 });
  mark('Rizzo', { left: 1230 });
  return state;
}

/** The rows of the list: table, group, people, time. */
const listOf = (page) =>
  page.locator('#printView tbody tr').evaluateAll((rows) =>
    rows.map((row) => {
      const cells = [...row.cells].map((c) => c.textContent);
      return [cells[0], ...cells.slice(4, 7)].join(' ').trim();
    }),
  );

for (const [when, now, shown, gone] of [
  [
    'with a second turn still to come',
    '2026-12-24T21:10:00+01:00',
    ['Q4 10/10 | Romano', 'R1 8/8 | Marino'],
    /Riva|Greco|Rizzo/,
  ],
  [
    'with the second turn at its tables',
    '2026-12-24T21:55:00+01:00',
    ['Q4 10/10 | Romano', 'R1 8/8 | Marino'],
    /Riva|Greco|Rizzo/,
  ],
])
  test(`the sheet of an hour has who is there and who is still to come, not who is gone: ${when}`, async () => {
    const { page, context, errors } = await openTimed(browser, { state: await someGone(), now, ...TABLET });
    await page.evaluate(() => (window.print = () => {}));
    const screen = await tablesOf(page, '#app .plan');
    await stampa(page).click();
    const paper = await tablesOf(page, '#printView');
    const texts = paper.map((t) => t.text);
    for (const text of shown) assert.ok(texts.includes(text), `${text} in ${texts.join('; ')}`);
    assert.doesNotMatch(texts.join('; '), gone);
    // Every table that has somebody on screen has the same on paper; people and seats are both written there.
    const bare = (t) => t.text.replace(/\b(\d+)\/\1\b/, '$1');
    const onPaper = new Map(paper.map((t) => [t.text.split(' ')[0], t]));
    for (const t of screen.filter((s) => !/free/.test(s.look))) {
      const same = paper.find((p) => bare(p) === t.text && p.look === t.look);
      assert.ok(same, `${t.text} (${t.look}): ${onPaper.get(t.text.split(' ')[0])?.text}`);
    }
    assert.equal(paper.length, screen.length);
    // The list names the group drawn on each table.
    const list = await listOf(page);
    assert.doesNotMatch(list.join('; '), gone);
    assert.ok(list.includes('R1 Marino 8 21:40'), list.join('; '));
    assert.ok(list.includes('S2'), 'a table nobody has any more is empty');
    assert.deepEqual(errors, []);
    await context.close();
  });

test('before the service the sheet has every group at its table, as decided', async () => {
  const { page, context, errors } = await openTimed(browser, { now: '2026-12-24T16:00:00+01:00', ...TABLET });
  await page.evaluate(() => (window.print = () => {}));
  await stampa(page).click();
  const paper = await tablesOf(page, '#printView');
  assert.deepEqual(
    paper.filter((t) => t.look || !/ \d+\/\d+/.test(t.text)),
    [],
  );
  assert.deepEqual(errors, []);
  await context.close();
});

test('the saved file keeps the chairs nobody uses as light as the screen', async () => {
  const state = await someGone();
  const { page, context } = await openTimed(browser, { state, ...TABLET });
  await page.evaluate(() => (window.claude = { use: async () => ({ save: async (file) => (window.__file = file) }) }));
  await stampa(page).click();
  await page.waitForFunction(() => window.__file);
  const file = await page.evaluate(() => window.__file.data);
  const alone = await context.newPage();
  await alone.setContent(file.replace(/<script>.*<\/script>/s, ''));
  const chair = await alone.evaluate(() => getComputedStyle(document.querySelector('.table.free .chair')).opacity);
  assert.equal(chair, '0.55');
  await context.close();
});
