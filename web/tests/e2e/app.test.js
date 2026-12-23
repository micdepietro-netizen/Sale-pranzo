// Prove della pagina come la usa una persona: pianta, tavolo selezionato,
// elenco, serate, impostazioni, serata nel tempo, stampa e salvataggio.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import browserHelpers from '../browser.cjs';

const { launch, openApp, idle } = browserHelpers;
let browser;
before(async () => (browser = await launch()));
after(() => browser.close());

const tableCount = (page) => page.locator('#plan g[data-i]').count();
const kpi = (page, i) => page.locator('#kpis .kpi b').nth(i).textContent();

/** Centro del primo modulo di un tavolo, in coordinate dello schermo. */
async function tableCenter(page, i) {
  return page
    .locator(`#plan g[data-i="${i}"] rect`)
    .first()
    .evaluate((r) => {
      const b = r.getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    });
}

/** Punto della pianta (cm) in coordinate dello schermo. */
function planPoint(page, x, y) {
  return page.locator('#plan').evaluate(
    (svg, [px, py]) => {
      const p = svg.createSVGPoint();
      p.x = px;
      p.y = py;
      const s = p.matrixTransform(svg.getScreenCTM());
      return { x: s.x, y: s.y };
    },
    [x, y],
  );
}

describe('first opening', () => {
  test('arranges the 17 sample groups by itself, without errors', async () => {
    const { page, context, errors } = await openApp(browser);
    assert.equal(await tableCount(page), 17);
    assert.equal(await kpi(page, 2), '127');
    assert.match(await page.locator('#msgs').textContent(), /Tutti i passaggi sono rispettati/);
    assert.equal(await page.locator('#resTable tbody tr').count(), 17);
    assert.equal(await page.isDisabled('#undo'), false, 'the arrangement can be undone');
    assert.match(await page.locator('#rooms').textContent(), /Saletta8,92 × 4,40 m misurati · 39,25 m²/);
    assert.deepEqual(errors, []);
    await context.close();
  });
});

describe('editing a table', () => {
  test('select, change shape, heads, rotate, mirror, delete and undo', async () => {
    const { page, context, errors } = await openApp(browser);
    await page.click('#clear');
    assert.equal(await tableCount(page), 0);
    await page.click('#add');
    assert.equal(await page.textContent('#add'), 'Tocca la pianta…');
    let pt = await planPoint(page, 1800, 1000);
    await page.mouse.click(pt.x, pt.y);
    assert.equal(await tableCount(page), 1);
    assert.equal(await page.textContent('#selt'), 'Tavolo Q1 · 4 posti · 1 moduli');
    pt = await planPoint(page, 30, 30);
    await page.mouse.click(pt.x, pt.y);
    assert.equal(await tableCount(page), 1, 'not added outside the rooms');
    await page.click('#add');

    await page.click('#kplus');
    await page.click('#kplus');
    assert.equal(await page.textContent('#kval'), '3 · 240 cm');
    assert.equal(await page.textContent('#selt'), 'Tavolo Q1 · 8 posti · 3 moduli');
    await page.click('#kminus');
    await page.uncheck('#hd0');
    assert.equal(await page.textContent('#selt'), 'Tavolo Q1 · 5 posti · 2 moduli');
    await page.selectOption('#selsh', 'L');
    assert.equal(await page.isVisible('#mir'), true);
    assert.equal(await page.textContent('#armlab'), 'Braccio');
    await page.click('#aplus');
    assert.equal(await page.textContent('#aval'), '3 · 240 cm');
    await page.click('#aminus');
    await page.click('#mir');
    await page.click('#rot');
    await page.uncheck('#inn');
    await page.selectOption('#selsh', 'U');
    assert.equal(await page.textContent('#armlab'), 'Bracci');
    await page.selectOption('#selsh', 'I');
    assert.equal(await page.isVisible('#armrow'), false);
    await page.check('#lock');
    assert.match(await page.locator('#plan g[data-i="0"] text').textContent(), /fisso/);

    await page.click('#del');
    assert.equal(await tableCount(page), 0);
    assert.equal(await page.isVisible('#selbox'), false);
    await page.click('#undo');
    assert.equal(await tableCount(page), 1);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('drag with the mouse snaps to 5 cm; keys move, rotate, delete', async () => {
    const { page, context, errors } = await openApp(browser);
    await page.click('#clear');
    await page.click('#add');
    const pt = await planPoint(page, 1800, 1000);
    await page.mouse.click(pt.x, pt.y);
    await page.click('#add');
    const before = JSON.parse(await page.evaluate(() => localStorage.getItem('simSale2'))).tables[0];
    const c = await tableCenter(page, 0);
    const to = await planPoint(page, 1900, 1100);
    const from = await planPoint(page, 1800, 1000);
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.mouse.move(c.x + (to.x - from.x), c.y + (to.y - from.y), { steps: 5 });
    await page.mouse.up();
    const moved = JSON.parse(await page.evaluate(() => localStorage.getItem('simSale2'))).tables[0];
    assert.equal(moved.x % 5, 0);
    assert.ok(Math.abs(moved.x - before.x - 100) <= 5 && Math.abs(moved.y - before.y - 100) <= 5);

    await page.focus('#plan');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    const keyed = JSON.parse(await page.evaluate(() => localStorage.getItem('simSale2'))).tables[0];
    assert.deepEqual([keyed.x - moved.x, keyed.y - moved.y], [5, 25]);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('r');
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('#selbox'), false);
    await page.keyboard.press('Delete');
    assert.equal(await tableCount(page), 1, 'nothing selected: nothing deleted');
    await page.mouse.click(c.x + (to.x - from.x), c.y + (to.y - from.y));
    await page.keyboard.press('Delete');
    assert.equal(await tableCount(page), 0);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('on a phone the first touch only selects', async () => {
    const { page, context, errors } = await openApp(browser, { viewport: { width: 400, height: 800 } });
    const c = await tableCenter(page, 0);
    await page
      .locator('#plan g[data-i="0"] rect')
      .first()
      .dispatchEvent('pointerdown', { pointerType: 'touch', clientX: c.x, clientY: c.y, pointerId: 1 });
    assert.equal(await page.isVisible('#selbox'), true);
    const empty = await planPoint(page, 1300, 1450);
    await page
      .locator('#plan')
      .dispatchEvent('pointerdown', { pointerType: 'touch', clientX: empty.x, clientY: empty.y, pointerId: 1 });
    assert.equal(await page.isVisible('#selbox'), false);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('assign a reservation to a table', async () => {
    const { page, context, errors } = await openApp(browser);
    const c = await tableCenter(page, 0);
    await page.mouse.click(c.x, c.y);
    await page.selectOption('#selp', '');
    assert.match(await page.textContent('#msgs'), /Senza tavolo assegnato/);
    assert.deepEqual(errors, []);
    await context.close();
  });
});

describe('free zones', () => {
  test('draw a free zone and delete it', async () => {
    const { page, context, errors } = await openApp(browser);
    await page.click('#clear');
    const count = () => page.locator('#plan g[data-z]').count();
    assert.equal(await count(), 1);
    await page.click('#zone');
    assert.equal(await page.textContent('#zone'), 'Trascina sulla pianta…');
    const a = await planPoint(page, 1600, 1300);
    const b = await planPoint(page, 1800, 1450);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 4 });
    await page.mouse.up();
    assert.equal(await count(), 2);
    const tiny = await planPoint(page, 1610, 1310);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(tiny.x, tiny.y);
    await page.mouse.up();
    assert.equal(await count(), 2, 'too small zones are ignored');
    const mid = await planPoint(page, 1700, 1400);
    await page.mouse.click(mid.x, mid.y);
    assert.equal(await count(), 1);
    await page.click('#zone');
    assert.equal(await page.textContent('#zone'), 'Zona libera');
    await page.click('#add');
    await page.click('#zone');
    assert.equal(await page.textContent('#add'), 'Aggiungi tavolo', 'zone mode turns add mode off');
    await page.click('#zone');
    assert.deepEqual(errors, []);
    await context.close();
  });
});

describe('reservations list', () => {
  test('add at the top, edit, sort, delete', async () => {
    const { page, context, errors } = await openApp(browser);
    await page.click('#addRes');
    assert.equal(await page.inputValue('#rn0'), 'Nuova');
    await page.fill('#rn0', 'Zeta');
    await page.press('#rn0', 'Tab');
    await page.fill('#rp0', '7');
    await page.press('#rp0', 'Tab');
    await page.selectOption('#rs0', 'L');
    await page.selectOption('#rc0', 'no');
    await page.selectOption('#rr0', 'S');
    assert.equal(await kpi(page, 2), '134');
    await page.selectOption('#resSort', 'nome');
    assert.equal(await page.inputValue('#rn0'), 'Gruppo 1');
    await page.selectOption('#resSort', 'persone');
    assert.equal(await page.inputValue('#rp0'), '16');
    await page.selectOption('#resSort', 'ora');
    await page.selectOption('#resSort', 'sala');
    await page.selectOption('#resSort', '');
    const rows = await page.locator('#resTable tbody tr').count();
    await page.click('[data-del="0"]');
    assert.equal(await page.locator('#resTable tbody tr').count(), rows - 1);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('copy and paste the list, then arrange it', async () => {
    const { page, context, errors } = await openApp(browser);
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
    await page.click('#copyR');
    assert.match(await page.inputValue('#rtext'), /^Gruppo 1;20:30;4;120;;A;;1/);
    await page.fill('#rtext', 'Colombo;20:30;28;120;;A;\nBallo;20:30;14;120;;A;');
    await page.click('#pasteR');
    assert.equal(await page.locator('#resTable tbody tr').count(), 2);
    assert.match(await page.textContent('#resnote'), /caricate dal testo/);
    await page.fill('#rtext', 'niente');
    await page.click('#pasteR');
    assert.equal(await page.locator('#resTable tbody tr').count(), 2, 'invalid text changes nothing');
    await page.click('#pack');
    await idle(page);
    assert.equal(await kpi(page, 2), '42');
    assert.match(await page.locator('#resTable td.o').first().textContent(), /posti/);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('list from the tables on the plan, and random reservations', async () => {
    const { page, context, errors } = await openApp(browser);
    await page.click('#fromPlan');
    assert.equal(await page.locator('#resTable tbody tr').count(), 17);
    assert.match(await page.inputValue('#rn0'), /^Gruppo/);
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
    await page.fill('#g-n', '5');
    await page.click('#gen');
    assert.equal(await page.locator('#resTable tbody tr').count(), 5);
    await page.click('#clear');
    await page.click('#fromPlan');
    assert.equal(await page.locator('#resTable tbody tr').count(), 5, 'no tables: list unchanged');
    assert.deepEqual(errors, []);
    await context.close();
  });
});

describe('layout tools', () => {
  test('party preset, capacity fill and settings', async () => {
    const { page, context, errors } = await openApp(browser);
    await page.click('#festa');
    assert.equal(await page.isChecked('#p-party'), true);
    assert.equal(await kpi(page, 5), '80', 'four rows of 20 in Quadrata');
    await page.check('#p-doors');
    assert.equal(await page.locator('#plan text', { hasText: 'porta chiusa' }).count(), 0);
    await page.uncheck('#p-doors');
    assert.equal(await page.locator('#plan text', { hasText: 'porta chiusa' }).count(), 2);
    await page.check('#p-merge');
    await page.uncheck('#p-merge');
    await page.uncheck('#p-party');
    await page.fill('#p-seat', '200');
    await page.press('#p-seat', 'Tab');
    assert.match(await page.textContent('#msgs'), /passaggio/);
    await page.fill('#p-seat', '0');
    await page.press('#p-seat', 'Tab');
    await page.fill('#p-seat', '45');
    await page.press('#p-seat', 'Tab');
    await page.fill('#p-wallc', '-1');
    await page.press('#p-wallc', 'Tab');
    await page.fill('#p-wallc', '0');
    await page.press('#p-wallc', 'Tab');
    await page.selectOption('#p-comfort', 'comodo');
    await page.uncheck('#p-wall');
    await page.uncheck('#p-rows');
    await page.uncheck('#showDim');
    await page.uncheck('#showAisle');
    await page.check('#p-party');
    const saved = JSON.parse(await page.evaluate(() => localStorage.getItem('simSale2')));
    assert.deepEqual(
      [saved.p.comfort, saved.p.wall, saved.p.rows, saved.p.dims, saved.p.wallc],
      ['comodo', false, false, false, 0],
    );
    await page.click('#fill');
    await idle(page);
    assert.equal(await page.isChecked('#p-party'), false);
    assert.ok((await tableCount(page)) > 30);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('copy and paste the layout as text', async () => {
    const { page, context, errors } = await openApp(browser);
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
    await page.click('#copyL');
    const text = await page.inputValue('#ltext');
    assert.equal(JSON.parse(text).length, 17);
    await page.click('#clear');
    await page.fill('#ltext', text);
    await page.click('#pasteL');
    assert.equal(await tableCount(page), 17);
    await page.fill('#ltext', 'rotto');
    await page.click('#pasteL');
    assert.match(await page.inputValue('#ltext'), /Testo non valido/);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('zoom keeps working', async () => {
    const { page, context, errors } = await openApp(browser);
    await page.click('[data-zoom="plan"][data-d="1"]');
    await page.click('[data-zoom="plan"][data-d="1"]');
    assert.equal(await page.textContent('#zv-plan'), '200%');
    await page.click('[data-zoom="plan"][data-d="0"]');
    assert.equal(await page.textContent('#zv-plan'), '100%');
    await page.click('[data-zoom="plan"][data-d="-1"]');
    assert.equal(await page.textContent('#zv-plan'), '100%');
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('print in the browser fills the print view', async () => {
    const { page, context, errors } = await openApp(browser, {
      init: () => (window.print = () => (window.__printed = true)),
    });
    await page.fill('#scName', 'Prova');
    await page.click('#print');
    assert.equal(await page.evaluate(() => window.__printed), true);
    assert.match(await page.textContent('#printView h1'), /Disposizione Prova/);
    assert.equal(await page.locator('#printView tbody tr').count(), 17);
    assert.equal(await page.locator('#printView svg#planPrint g[data-i]').count(), 17);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('print inside Claude saves a file to open, and says when it cannot', async () => {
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
      const { page, context, errors } = await openApp(browser, { init: [init, save] });
      await page.click('#print');
      await page.waitForFunction(() => document.getElementById('busy').textContent !== '');
      assert.match(await page.textContent('#busy'), expected);
      const file = await page.evaluate(() => window.__file);
      assert.equal(file.filename, 'Disposizione 31-12.html');
      assert.match(file.data, /^<!DOCTYPE html>.*<script>addEventListener\('load'.*<\/script><\/body><\/html>$/s);
      assert.deepEqual(errors, []);
      await context.close();
    }
  });

  test('print in the Android app uses the app', async () => {
    const init = () => (window.AndroidApp = { print: (t) => (window.__androidPrint = t) });
    const { page, context, errors } = await openApp(browser, { init });
    await page.click('#print');
    assert.equal(await page.evaluate(() => window.__androidPrint), 'Disposizione 31/12');
    assert.deepEqual(errors, []);
    await context.close();
  });
});

describe('saved evenings and storage', () => {
  test('save, open and delete an evening; the page remembers everything on reload', async () => {
    const { page, context, errors } = await openApp(browser);
    await page.fill('#scName', 'Capodanno');
    await page.click('#scSave');
    assert.equal(await page.textContent('#scSave'), 'Salvata');
    assert.match(await page.textContent('#scList'), /Capodanno · salvata il/);
    await page.click('#clear');
    await page.check('#p-doors');
    await page.click('#scLoad');
    assert.equal(await tableCount(page), 17);
    assert.equal(await page.isChecked('#p-doors'), false);
    assert.equal(await page.inputValue('#scName'), 'Capodanno');
    await page.click('#scDel');
    assert.equal(await page.textContent('#scList'), 'Nessuna');
    await page.click('#scLoad');
    await page.click('#scDel');
    await page.fill('#scName', ' ');
    await page.click('#scSave');
    assert.equal(await page.textContent('#scList'), 'Nessuna');
    assert.deepEqual(errors, []);
    await context.close();
  });
});

describe('saved state', () => {
  test('the page remembers tables, evenings and the open tab on reload', async () => {
    const { page, context, errors } = await openApp(browser);
    await page.click('#scSave');
    await page.click('#tab-sim');
    await page.reload();
    await idle(page);
    assert.equal(await tableCount(page), 17);
    assert.match(await page.textContent('#scList'), /31\/12/);
    assert.equal(await page.isVisible('#v-sim'), true);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('works when the browser refuses to save, or the saved data is broken', async () => {
    const init = () => {
      localStorage.setItem('simSale2', '{rotto');
      Storage.prototype.setItem = () => {
        throw new Error('quota');
      };
    };
    const { page, context, errors } = await openApp(browser, { init });
    assert.equal(await tableCount(page), 17);
    await page.click('#clear');
    assert.equal(await tableCount(page), 0);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('inside Claude: starts from the data the page was given, and offers its state', async () => {
    const init = () => {
      const data = {
        tables: [{ x: 1600, y: 800, k: 2, h: [1, 1], p: 1 }],
        res: [{ id: 1, n: 'Rossi', t: '20:30', p: 6, d: 120, r: '' }],
        tab: 'sim',
      };
      window.claude = { hot: { ready: (start) => start(data), snapshot: (get) => (window.__snapshot = get) } };
    };
    const { page, context, errors } = await openApp(browser, { init });
    assert.equal(await tableCount(page), 1);
    assert.equal(await page.isVisible('#v-sim'), true);
    assert.match(await page.textContent('#stats'), /1 \/ 1gruppi serviti/);
    assert.equal(await page.evaluate(() => window.__snapshot().res[0].n), 'Rossi');
    assert.deepEqual(errors, []);
    await context.close();
  });
});

describe('messages', () => {
  test('groups without room, groups split to fit, groups lost in the evening', async () => {
    const { page, context, errors } = await openApp(browser);
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
    await page.fill('#rtext', 'Grande;20:30;400;120\nMedio;20:30;40;120\nTardi;23:50;2;60\nPiccolo;20:30;2;60');
    await page.click('#pasteR');
    const cells = () => page.locator('#resTable td.o').allTextContents();
    // Prima di disporre, la colonna mostra cosa succederebbe nella serata con i tavoli in pianta.
    assert.deepEqual((await cells()).slice(2), ["perso: oltre l'ultimo ingresso", 'S1 alle 20:30']);
    await page.click('#pack');
    await idle(page);
    const msgs = await page.textContent('#msgs');
    assert.match(msgs, /Non c'è posto per Grande \(400 persone\)\. I tavoli di un gruppo stanno in una sola sala/);
    assert.match(msgs, /Medio \(40 persone\) diviso in \d tavoli per farlo stare/);
    assert.equal((await cells())[0], "non c'è posto");
    assert.deepEqual(errors, []);
    await context.close();
  });
});

describe('evening over time', () => {
  test('stats, slider, play, chart and back', async () => {
    const { page, context, errors } = await openApp(browser);
    await page.click('#tab-sim');
    assert.equal(await page.isVisible('#v-sim'), true);
    assert.match(await page.textContent('#stats'), /17 \/ 17gruppi serviti/);
    assert.equal(await page.locator('#gantt .bar').count(), 17);
    await page.locator('#tslider').fill('1290');
    assert.equal(await page.textContent('#clock'), '21:30');
    assert.match(await page.textContent('#nowtxt'), /Alle 21:30: \d+ persone sedute/);
    await page.locator('#occ').scrollIntoViewIfNeeded();
    const box = await page.locator('#occ').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 100);
    assert.equal(await page.isVisible('#tip'), true);
    await page.mouse.click(box.x + box.width / 2, box.y + 100);
    await page.mouse.move(0, 0);
    assert.equal(await page.isVisible('#tip'), false);
    await page.click('#play');
    assert.equal(await page.getAttribute('#play', 'aria-label'), 'Pausa');
    await page.waitForTimeout(500);
    await page.click('#play');
    assert.equal(await page.getAttribute('#play', 'aria-label'), 'Avvia animazione');
    await page.locator('#tslider').fill(await page.getAttribute('#tslider', 'max'));
    await page.click('#play');
    await page.fill('#s-wait', '0');
    await page.press('#s-wait', 'Tab');
    await page.click('#tab-layout');
    assert.equal(await page.isVisible('#v-layout'), true);
    await page.selectOption('#s-order', 'SRQ');
    const saved = JSON.parse(await page.evaluate(() => localStorage.getItem('simSale2')));
    assert.deepEqual([saved.sim.wait, saved.sim.order], ['0', 'SRQ']);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('ends the animation at closing time', async () => {
    const { page, context, errors } = await openApp(browser, {
      init: () => (window.matchMedia = () => ({ matches: false })),
    });
    await page.click('#tab-sim');
    const max = await page.getAttribute('#tslider', 'max');
    await page.locator('#tslider').fill(String(+max - 5));
    await page.click('#play');
    await page.waitForFunction(() => document.getElementById('play').getAttribute('aria-label') === 'Avvia animazione');
    assert.equal(await page.inputValue('#tslider'), max);
    assert.deepEqual(errors, []);
    await context.close();
  });
});

describe('phone layout', () => {
  test('tables become cards with column labels', async () => {
    const { page, context, errors } = await openApp(browser, { viewport: { width: 400, height: 800 } });
    assert.equal(await page.locator('#resTable td').first().getAttribute('data-l'), 'Nome');
    assert.deepEqual(errors, []);
    await context.close();
  });
});
