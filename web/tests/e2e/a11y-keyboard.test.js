// Accessibility: text at 200%, touch targets, the keyboard and the focus.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PHONE,
  SCENES,
  TABLET,
  button,
  cutText,
  dialog,
  everywhere,
  more,
  open,
  outOfReach,
  settled,
  show,
  smallTargets,
  unreached,
  useBrowser,
} from './a11y.kit.mjs';

useBrowser();

for (const size of [PHONE, TABLET]) {
  test(`with text at 200% every control is reached and no text is lost, ${size.name}`, async () => {
    const app = await open(size);
    app.large = true;
    const failures = [];
    for (const scene of SCENES) {
      try {
        await show(app, scene);
        for (const f of [...(await app.page.evaluate(cutText)), ...(await outOfReach(app.page))])
          failures.push(`${scene[0]}: ${f}`);
      } catch (error) {
        failures.push(`${scene[0]}: ${error.message.split('\n')[0]}`);
      }
    }
    await app.context.close();
    assert.deepEqual(failures, []);
  });

  test(`touch targets are large enough, ${size.name}`, async () => {
    await everywhere(size, {}, smallTargets);
  });

  test(`everything is reached with the Tab and arrow keys, ${size.name}`, async () => {
    await everywhere(size, {}, unreached);
  });
}

/** [what opens, on which scene, the button that opens it, the sizes]. */
const OPENERS = [
  ['the sheet of a table', 'plan', (page) => page.locator('[data-table="Q2"]')],
  ['the options of arranging', 'plan', (page) => button(page, 'Opzioni per disporre'), ['phone']],
  ['the list of checks', 'plan', (page) => page.getByRole('button', { name: /problemi/ })],
  ['the sheet of a booking', 'bookings', (page) => page.getByRole('button', { name: /Bianchi/ })],
  ['the sort menu', 'bookings', (page) => button(page, 'Ordina')],
  ['the menu of the bookings', 'bookings', (page) => button(page, 'Altre azioni')],
  ['the options from the bookings', 'bookings', (page) => button(page, 'Opzioni per disporre')],
  ['the question before deleting a booking', 'sheet of a booking', (page) => button(dialog(page), 'Elimina')],
  [
    'the question before emptying the plan',
    'arranging options',
    (page) => page.getByRole('button', { name: 'Svuota la pianta' }),
  ],
  [
    'the question before deleting an evening',
    'saved evenings',
    (page) => page.getByRole('button', { name: /^Altre azioni per/ }),
  ],
  ['the table every half hour', 'serata, summary', (page) => button(page, 'Tabella ogni 30 minuti')],
  ['the saved evenings', 'altro', (page) => page.getByRole('button', { name: /^Serate salvate/ }), ['phone']],
  ['the minimum spaces', 'altro', (page) => page.getByRole('button', { name: /^Spazi minimi/ }), ['phone']],
  ['the layout as text', 'altro', (page) => page.getByRole('button', { name: /^(Disposizione|Copia o carica)/ })],
];

/** Where the focus is: in what was opened, or the name of what has it. */
const focus = () => {
  const e = document.activeElement;
  const layer = e.closest('dialog.confirm, .menu, [role="dialog"], .half-hours, .more-page');
  return layer ? 'inside' : (e.getAttribute('aria-label') ?? e.textContent).trim().slice(0, 40);
};

for (const size of [PHONE, TABLET]) {
  test(`the focus goes into what opens and comes back when it closes, ${size.name}`, async () => {
    const app = await open(size);
    const failures = [];
    for (const [what, scene, opener, sizes] of OPENERS) {
      if (sizes && !sizes.includes(size.name)) continue;
      try {
        await show(
          app,
          SCENES.find(([name]) => name === scene),
        );
        const button_ = opener(app.page);
        await button_.focus();
        const before = await app.page.evaluate(focus);
        await app.page.keyboard.press('Enter');
        // The dots of a saved evening show "Elimina", which asks.
        if (what === 'the question before deleting an evening') await app.page.keyboard.press('Enter');
        await settled(app.page);
        const opened = await app.page.evaluate(focus);
        // The list of a tablet stays in sight beside the page.
        const beside = size === TABLET && what === 'the layout as text';
        if (opened !== 'inside' && !beside) failures.push(`${what}: the focus stays on "${opened}"`);
        if (await app.page.locator('.more-page, .more .text-page').count())
          await app.page.evaluate(() => window.appBack());
        else await app.page.keyboard.press('Escape');
        await settled(app.page);
        const back = await app.page.evaluate(focus);
        const same = back === before || (what.includes('deleting an evening') && back !== '');
        if (!same) failures.push(`${what}: the focus comes back to "${back}", not "${before}"`);
      } catch (error) {
        failures.push(`${what}: ${error.message.split('\n')[0]}`);
      }
    }
    await app.context.close();
    assert.deepEqual(failures, []);
  });
}

test('a table and a free zone are put on the plan with the keyboard', async () => {
  const app = await open(TABLET);
  await show(app, SCENES[0]);
  const { page } = app;
  const tables = () => page.locator('[data-table]').count();
  const zones = () => page.locator('[data-zone]').count();
  const plan = page.getByRole('group', { name: /^Pianta delle tre sale/ });
  const [had, free] = [await tables(), await zones()];

  await button(page, 'Aggiungi tavolo').focus();
  await page.keyboard.press('Enter');
  await plan.focus();
  await page.keyboard.press('Enter');
  assert.equal(await tables(), had + 1);
  assert.equal(await button(page, 'Aggiungi tavolo').getAttribute('aria-pressed'), 'false');
  await page.keyboard.press('Escape');

  await button(page, 'Zona libera').focus();
  await page.keyboard.press('Enter');
  await plan.focus();
  await page.keyboard.press('Enter');
  assert.equal(await zones(), free + 1);
  // Chosen with Tab, deleted with the key that deletes a table.
  await page.locator('[data-zone]').last().focus();
  await page.keyboard.press('Delete');
  assert.equal(await zones(), free);
  await app.context.close();
});

/** The knob is drawn by the track itself, so it is compared apart. */
test('the knob of a switch that is on stands out from its track, light and dark', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const app = await open(PHONE, { colorScheme });
    await show(app, ['', (page) => more(page, /^Spazi minimi/)]);
    const ratio = await app.page
      .locator('[aria-checked="true"] > .knob')
      .first()
      .evaluate((e) => {
        const luminance = (color) => {
          const [r, g, b] = color
            .match(/[\d.]+/g)
            .map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const [hi, lo] = [getComputedStyle(e, '::after'), getComputedStyle(e)]
          .map((style) => luminance(style.backgroundColor))
          .sort((a, b) => b - a);
        return (hi + 0.05) / (lo + 0.05);
      });
    assert.ok(ratio >= 3, `${colorScheme}: ${ratio}`);
    await app.context.close();
  }
});

/** The scenes with a main button, by the names of the kit. */
const MAIN = [
  'plan',
  'arranging options',
  'bookings',
  'random example',
  'serata, no bookings',
  'saved evenings',
  'server settings',
];

/** The main buttons, how far their edge stands out, and how far their color is from the red. */
const mainButtons = (page) =>
  page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('i'));
    const computed = (color) => {
      probe.style.color = color;
      return getComputedStyle(probe).color;
    };
    const numbers = (color) => color.match(/-?[\d.]+(?:e-?\d+)?/g).map(Number);
    const [action, edge, ground, sheet] = ['--action', '--action-edge', '--ground', '--glass-solid'].map((name) =>
      computed(`var(${name})`),
    );
    const luminance = (rgb) => {
      const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (one, other) => {
      const [hi, lo] = [luminance(one), luminance(other)].sort((a, b) => b - a);
      return (hi + 0.05) / (lo + 0.05);
    };
    const oklab = (name) => numbers(computed(`color-mix(in oklab, var(${name}), var(${name}))`));
    const fill = numbers(action).slice(0, 3);
    const [r, g, b, a = 1] = numbers(edge);
    const ring = [r, g, b].map((v, i) => v * a + fill[i] * (1 - a));
    const seen = [...document.querySelectorAll('.shell button, .shell .pri')]
      .filter((e) => getComputedStyle(e).backgroundColor === action)
      .map((e) => ({
        name: e.className || e.textContent,
        edged: getComputedStyle(e).boxShadow.includes(`${edge} 0px 0px 0px 1px inset`),
        text: contrast(numbers(getComputedStyle(e).color), fill),
      }));
    const [main, red] = [oklab('--action'), oklab('--problem')];
    probe.remove();
    return {
      seen,
      clear: a === 0,
      ring: [ground, sheet].map((under) => contrast(ring, numbers(under).slice(0, 3))),
      apart: Math.hypot(...main.map((v, i) => v - red[i])),
    };
  });

test('the main button is told from the one that deletes, and from its sheet, light and dark', async () => {
  const apart = {};
  for (const colorScheme of ['light', 'dark']) {
    const app = await open(PHONE, { colorScheme });
    for (const name of MAIN) {
      await show(
        app,
        SCENES.find(([scene]) => scene === name),
      );
      const found = await mainButtons(app.page);
      assert.ok(found.seen.length, `${colorScheme}, ${name}: no main button`);
      for (const { name: which, edged, text } of found.seen) {
        assert.ok(edged, `${colorScheme}, ${name}: no edge on ${which}`);
        assert.ok(text >= 4.5, `${colorScheme}, ${name}: ${which} ${text}`);
      }
      // The light wine stands out alone; the dark one by its edge.
      assert.equal(found.clear, colorScheme === 'light');
      if (colorScheme === 'dark') for (const ratio of found.ring) assert.ok(ratio >= 3, `${name}: edge ${ratio}`);
      apart[colorScheme] = found.apart;
    }
    await app.context.close();
  }
  assert.ok(apart.dark >= apart.light, `${apart.dark} < ${apart.light}`);
});

/** The faces with a main button, and with a quiet or a small one beside it. */
const BUTTONS = [
  ...SCENES.filter(([name]) => [...MAIN, 'pasted text with a wrong time', 'altro'].includes(name)),
  [
    'new evening',
    async (page) => {
      await more(page, /^Serate salvate/);
      await button(page, 'Nuova serata').click();
    },
  ],
];

/** What is the same in every main button, and in the letters of the quiet one. */
const buttonLooks = (page) =>
  page.evaluate(() => {
    const seen = (at) => [...document.querySelectorAll(at)].filter((e) => e.getClientRects().length);
    const look = (e) => {
      const s = getComputedStyle(e);
      const height = e.getBoundingClientRect().height;
      return { height, letters: [s.fontSize, s.fontWeight].join(), radius: s.borderTopLeftRadius };
    };
    return {
      main: seen('.pri').map((e) => ({
        ...look(e),
        color: [getComputedStyle(e).backgroundColor, getComputedStyle(e).color].join(),
        // Inside the button only the shine and the edge; the third falls on the plan.
        shadows: getComputedStyle(e).boxShadow.split(/,(?![^(]*\))/).length,
        floats: !!e.closest('.dock'),
      })),
      // Beside a main button in one row it is as tall as that.
      quiet: seen('.second').map((e) => ({ ...look(e), row: !!e.closest('.evening-card-actions, .text-actions') })),
      small: seen('.mini').map(look),
    };
  });

for (const size of [PHONE, TABLET])
  test(`the main button is the same everywhere, the quiet one has its letters, ${size.name}`, async () => {
    const app = await open(size);
    let main;
    const quiet = [];
    for (const scene of BUTTONS) {
      const [name] = scene;
      await show(app, scene);
      const found = await buttonLooks(app.page);
      for (const { shadows, floats, ...look } of found.main) {
        main ??= look;
        assert.deepEqual(look, main, name);
        assert.equal(shadows, floats ? 3 : 2, `${name}: only over the plan it casts a shadow`);
      }
      for (const { height, letters, radius, row } of found.quiet)
        assert.deepEqual([height, letters, radius], [row ? 52 : 48, main.letters, main.radius], name);
      for (const { height, letters } of found.small) assert.deepEqual([height, letters], [34, main.letters], name);
      quiet.push(...found.quiet);
    }
    assert.equal(main.height, 52);
    assert.equal(main.letters, '16px,650');
    assert.ok(quiet.length);
    await app.context.close();
  });

test('on a small phone the words of the buttons stay on one line, and whole in larger letters', async () => {
  const app = await open({ ...PHONE, viewport: { width: 360, height: 740 } });
  for (const scene of BUTTONS) {
    const [name] = scene;
    await show(app, scene);
    for (const size of ['100%', '130%']) {
      const wrong = await app.page.evaluate((fontSize) => {
        document.documentElement.style.fontSize = fontSize;
        return [...document.querySelectorAll('.pri, .second, .mini')]
          .map((e) => (e.matches('.split') ? e.firstElementChild : e))
          .filter((e) => {
            const range = document.createRange();
            const words = [...e.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.data.trim());
            if (!words || !e.getClientRects().length) return false;
            range.selectNodeContents(words);
            const [box, text] = [e, range].map((x) => x.getBoundingClientRect());
            const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
            const cut =
              text.left < box.left || text.right > box.right || text.top < box.top || text.bottom > box.bottom;
            const asOthers = lines === 1 && getComputedStyle(e).fontSize === '16px';
            return cut || (fontSize === '100%' && !asOthers);
          })
          .map((e) => e.textContent);
      }, size);
      assert.deepEqual(wrong, [], `${name}, ${size}`);
    }
  }
  await app.context.close();
});

test('the marked distance has the color of the current section, light and dark', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const app = await open(PHONE, { colorScheme });
    await show(app, ['', (page) => more(page, /^Spazi minimi/)]);
    await app.page.locator('.space').first().click();
    const color = await app.page.locator('.tabbar [aria-selected="true"]').evaluate((e) => getComputedStyle(e).color);
    const mark = app.page.locator('.measure.marked');
    assert.equal(await mark.locator('path').evaluate((e) => getComputedStyle(e).stroke), color);
    assert.equal(await mark.locator('rect').evaluate((e) => getComputedStyle(e).fill), color);
    await app.context.close();
  }
});
