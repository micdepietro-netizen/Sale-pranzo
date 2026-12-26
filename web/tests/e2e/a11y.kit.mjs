// What the accessibility tests share: the data, the faces of the app and the measures.
import assert from 'node:assert/strict';
import { after, before } from 'node:test';
import browserHelpers from '../browser.cjs';

const { idle, launch, openApp } = browserHelpers;

/** The browser of the test file that asks for it, closed after its tests. */
export let browser;
export function useBrowser() {
  before(async () => {
    browser = await launch();
  });
  after(async () => {
    await browser.close();
  });
}

export const PHONE = {
  name: 'phone',
  viewport: { width: 412, height: 892 },
  device: { hasTouch: true, isMobile: true },
};

export const TABLET = {
  name: 'tablet',
  viewport: { width: 1280, height: 800 },
  device: { hasTouch: true, isMobile: true },
};

export const table = (x, y, more) => ({ x, y, k: 2, h: [1, 1], p: null, ...more });

export const group = (id, n, p, t, more) => ({ id, n, p, t, d: 120, r: '', ...more });

/**
 * Two tables too close, one fixed, one free, one L, a free zone, groups in
 * every state and at several times.
 */
export const DATA = {
  tables: [
    table(1600, 800, { p: 1 }),
    table(1870, 800, { p: 2 }),
    table(1600, 1100, {}),
    table(2000, 1100, { p: 3, lock: 1 }),
    table(1500, 400, { p: 4, sh: 'L', a: 2 }),
    table(400, 300, {}),
  ],
  res: [
    group(1, 'Rossi', 8, '20:30'),
    group(2, 'Bianchi <&> della Compagnia dei Portici', 6, '20:30'),
    group(3, 'Verdi', 6, '21:00'),
    group(4, 'Neri', 9, '19:30'),
    group(5, 'Gialli', 60, '20:00'),
    group(6, 'Blu', 2, '22:00'),
  ],
  nid: 7,
  zones: [[1900, 350, 200, 150]],
  name: '31/12',
};

export const EMPTY = { tables: [], res: [], name: '31/12' };

export const button = (scope, name) => scope.getByRole('button', { name, exact: true });

export const tab = (page, name) => page.getByRole('tab', { name, exact: true }).click();

export const dialog = (page) => page.getByRole('dialog');

/** The sheet of the second table, as a tap opens it. */
export const touchTable = async (page) => {
  await page.locator('[data-table="Q2"]').focus();
  await page.keyboard.press('Enter');
  await dialog(page).waitFor();
};

export const bookings = async (page) => {
  await tab(page, 'Prenotazioni');
  await page.locator('.bookings').waitFor();
};

export const bookingMenu = async (page, name, item) => {
  await bookings(page);
  await button(page, name).click();
  if (item) await page.getByRole('menuitem', { name: item }).click();
};

export const evening = async (page, view) => {
  await tab(page, 'Serata');
  if (view && (view !== 'Tavoli' || page.viewportSize().width < 1000))
    await page.getByRole('radio', { name: view }).click();
};

export const more = async (page, name) => {
  await tab(page, 'Altro');
  if (name) await page.getByRole('button', { name }).first().click();
};

export const saved = async (page) => {
  await more(page);
  await button(page, 'Salva').click();
  await idle(page);
  await page.getByRole('button', { name: /^Serate salvate/ }).click();
};

/** Every face of the app: [name, how to get there, options]. */
export const SCENES = [
  ['plan', async () => {}],
  ['live', (page) => tab(page, 'Live')],
  [
    'list of Live',
    async (page) => {
      await tab(page, 'Live');
      const list = page.getByRole('radio', { name: 'Elenco' });
      if (await list.count()) await list.click();
    },
  ],
  [
    'sheet of Live',
    async (page) => {
      await tab(page, 'Live');
      await page.locator('.live-section [data-table="Q2"]').focus();
      await page.keyboard.press('Enter');
      await dialog(page).waitFor();
    },
  ],
  ['plan of an empty evening', async () => {}, { data: EMPTY }],
  [
    'plan, road and add table',
    async (page) => {
      await button(page, 'Mostra passaggi e distanze').click();
      await page.locator('.plan .passages:not(.stale)').waitFor();
      await button(page, 'Aggiungi tavolo').click();
    },
  ],
  ['sheet of a table', touchTable],
  [
    'groups of a table',
    async (page) => {
      await touchTable(page);
      await button(dialog(page), 'Gruppo').click();
    },
  ],
  [
    'sheet of an L table',
    async (page) => {
      await page.locator('[data-index="4"]').focus();
      await page.keyboard.press('Enter');
    },
  ],
  [
    'arranging options',
    async (page) => {
      if (page.viewportSize().width < 1000) await button(page, 'Opzioni per disporre').click();
    },
  ],
  [
    'fill order',
    async (page) => {
      if (page.viewportSize().width < 1000) await button(page, 'Opzioni per disporre').click();
      await page.getByRole('button', { name: /^Riempi in ordine/ }).click();
    },
  ],
  [
    'question before emptying the plan',
    async (page) => {
      if (page.viewportSize().width < 1000) await button(page, 'Opzioni per disporre').click();
      await page.getByRole('button', { name: 'Svuota la pianta' }).click();
      await page.locator('dialog.confirm[open]').waitFor();
    },
  ],
  [
    'checks',
    async (page) => {
      await page.getByRole('button', { name: /problemi/ }).click();
      await dialog(page).waitFor();
    },
  ],
  ['bookings', bookings],
  ['bookings, none', bookings, { data: EMPTY }],
  [
    'sheet of a booking',
    async (page) => {
      await bookings(page);
      await page.getByRole('button', { name: /Bianchi/ }).click();
    },
  ],
  [
    'question before deleting a booking',
    async (page) => {
      await bookings(page);
      await page.getByRole('button', { name: /Bianchi/ }).click();
      await button(dialog(page), 'Elimina').click();
      await page.locator('dialog.confirm[open]').waitFor();
    },
  ],
  ['sort menu', (page) => bookingMenu(page, 'Ordina')],
  ['menu of the bookings', (page) => bookingMenu(page, 'Altre azioni')],
  [
    'pasted text with a wrong time',
    async (page) => {
      await bookingMenu(page, 'Altre azioni', 'Incolla prenotazioni');
      await page.getByRole('textbox').fill('Rossi; alle otto; 4');
      await button(page, 'Carica dal testo').click();
    },
  ],
  ['random example', (page) => bookingMenu(page, 'Altre azioni', 'Genera un esempio')],
  [
    'copy as text',
    async (page) => {
      await page.evaluate(() => (navigator.clipboard.writeText = () => Promise.reject(new Error('no'))));
      await bookingMenu(page, 'Altre azioni', 'Copia come testo');
      await dialog(page).waitFor();
    },
  ],
  ['serata, plan', (page) => evening(page)],
  ['serata, tables', (page) => evening(page, 'Tavoli')],
  ['serata, summary', (page) => evening(page, 'Riepilogo')],
  [
    'serata, every half hour',
    async (page) => {
      await evening(page, 'Riepilogo');
      await page.getByRole('button', { name: 'Tabella ogni 30 minuti' }).click();
    },
  ],
  ['serata, no bookings', (page) => evening(page), { data: EMPTY }],
  ['altro', (page) => more(page)],
  ['saved evenings', saved],
  [
    'question before deleting an evening',
    async (page) => {
      await saved(page);
      await page.getByRole('button', { name: /^Altre azioni per/ }).focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await page.locator('dialog.confirm[open]').waitFor();
    },
  ],
  [
    'minimum spaces',
    async (page) => {
      await more(page, /^Spazi minimi/);
      await page.getByRole('switch', { name: /Regole da festa/ }).click();
    },
  ],
  ['layout as text', (page) => more(page, /^(Disposizione|Copia o carica)/)],
  ['server settings', (page) => more(page, /^Impostazioni collegamento/)],
  ['notice that stays', async () => {}, { kept: true }],
  ['notice that stays over a sheet', touchTable, { kept: true }],
  ['notice that stays in Altro', (page) => more(page), { kept: true }],
];

/** Notices of shared editing not yet closed. */
export const KEPT = [
  { kind: 'unsent', id: '1', items: [{ name: 'Q2' }, { name: 'Q4' }], by: 'Francesca', evening: '' },
  { kind: 'deleted', id: '2', name: 'Capodanno secondo turno', onScreen: false },
];

/** Opens the app on the data of a scene and goes to it. */
export async function show(app, [, go, options]) {
  // Kept by the window over a reload; storage written just before one may not be.
  const scene = { ...(options?.data ?? DATA), large: app.large, kept: options?.kept && KEPT, config: app.config };
  await app.page.evaluate((s) => (window.name = s), JSON.stringify(scene));
  await app.page.reload();
  await idle(app.page);
  await go(app.page);
  await idle(app.page);
  await settled(app.page);
}

export async function settled(page) {
  await page.waitForTimeout(120);
  // The pulse of the dot never ends.
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running' || a.animationName === 'problem-pulse'),
  );
}

export async function open(size, device = {}, url) {
  return openApp(browser, {
    url,
    viewport: size.viewport,
    device: { ...size.device, ...device },
    init: () => {
      const { large, kept, config, ...scene } = JSON.parse(window.name || '{"tables":[],"res":[]}');
      // The text size of the person: the stylesheet sizes text in rem.
      if (large) {
        new MutationObserver((_, o) => {
          if (!document.documentElement) return;
          document.documentElement.style.fontSize = '200%';
          o.disconnect();
        }).observe(document, { childList: true, subtree: true });
      }
      localStorage.clear();
      localStorage.setItem('simSale2', JSON.stringify(scene));
      if (kept) localStorage.setItem('simSaleServer:notice', JSON.stringify(kept));
      if (config) localStorage.setItem('simSaleServer', JSON.stringify(config));
      window.print = () => {};
    },
  });
}

/** Runs check(page) on every scene and reports all that fails at once. */
export async function everywhere(size, device, check) {
  const app = await open(size, device);
  const failures = await through(app, SCENES, check);
  await app.context.close();
  assert.deepEqual(failures, []);
}

export async function through(app, scenes, check) {
  const failures = [];
  for (const scene of scenes) {
    try {
      await show(app, scene);
      for (const failure of await check(app.page, scene[0])) failures.push(`${scene[0]}: ${failure}`);
    } catch (error) {
      await app.page.screenshot({ path: `${process.env.SHOTS}/fail-${scene[0]}.png` });
      failures.push(`${scene[0]}: ${error.message.split('\n').slice(0, 8).join(' ')}`);
    }
  }
  assert.deepEqual(app.errors, []);
  return failures;
}

/** Controls with no name, as the browser computes it for a screen reader. */
export async function unnamed(page) {
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  const roles =
    /^(button|link|textbox|combobox|slider|tab|switch|radio|checkbox|menuitem|menuitemradio|spinbutton|dialog|radiogroup|tablist|menu|group|region|img|table|listbox)$/;
  const failures = [];
  for (const node of nodes) {
    const role = node.role?.value;
    if (node.ignored || !roles.test(role) || node.name?.value?.trim()) continue;
    // A group or an image without a name is only a way of laying out.
    if (role === 'group' || role === 'img') continue;
    const { node: dom } = await cdp.send('DOM.describeNode', { backendNodeId: node.backendDOMNodeId });
    failures.push(`${role} with no name: <${dom.localName} ${(dom.attributes ?? []).join(' ').slice(0, 60)}>`);
  }
  await cdp.detach();
  return failures;
}

/** Put on the page while it is measured: every layer is hit, no list fades. */
export const MEASURING = `*, *::before, *::after { pointer-events: auto !important; -webkit-mask-image: none !important;
  mask-image: none !important; caret-color: transparent !important; }
  .menu-outside { pointer-events: none !important; }`;

/**
 * Marks what is to be measured: texts, and the marks and outlines that carry a
 * meaning. Returns each with its color and the points where it is on top.
 */
export function collect() {
  const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (color) => {
    paint.clearRect(0, 0, 1, 1);
    paint.fillStyle = color;
    paint.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const opacity = (element) => {
    let all = 1;
    for (let e = element; e; e = e.parentElement) all *= +getComputedStyle(e).opacity;
    return all;
  };
  const seen = (element) =>
    element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
    !element.closest('.sr-only, [inert], :disabled, [aria-disabled="true"], title, option');
  /** Points of a rectangle where nothing else lies over the element. */
  const onTop = (element, box) => {
    const points = [];
    for (let i = 0; i < 7; i++)
      for (let j = 0; j < 5; j++) {
        const x = Math.floor(box.left + 1 + ((box.width - 2) * i) / 6);
        const y = Math.floor(box.top + 1 + ((box.height - 2) * j) / 4);
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
        const hit = document.elementFromPoint(x, y);
        if (hit && (hit === element || element.contains(hit))) points.push([x, y]);
      }
    return points;
  };
  const items = [];
  const add = (element, box, color, least, what, mark = false, casing = 'transparent') => {
    if (box.width < 3 || box.height < 3) return;
    const points = onTop(element, box);
    if (!points.length) return;
    const [r, g, b, a] = rgba(color);
    if (!a) return;
    items.push({ what, least, mark, color: [r, g, b, a * opacity(element)], casing: rgba(casing), points });
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement;
    const text = node.textContent.trim();
    if (!text || element.closest('style, script, svg:not(.plan, .art, .spaces-drawing, .time-slider svg)')) continue;
    if (!seen(element)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const style = getComputedStyle(element);
    const svg = element instanceof SVGElement;
    const size = parseFloat(style.fontSize) * (svg ? element.getScreenCTM().a : 1);
    // Text of the plan shrunk under 7 px is a drawing, read by zooming in.
    if (size < 7) continue;
    const large = size >= 24 || (size >= 18.66 && +style.fontWeight >= 700);
    for (const { left, top, width, height } of range.getClientRects()) {
      // The line box is taller than the letters.
      const letters = { left, top: top + height * 0.15, width, height: height * 0.7 };
      add(element, letters, svg ? style.fill : style.color, large ? 3 : 4.5, `"${text.slice(0, 30)}"`);
    }
  }
  for (const field of document.querySelectorAll('input:not([type="time"]), textarea, select')) {
    if (!seen(field) || !field.value) continue;
    const box = field.getBoundingClientRect();
    add(field, box, getComputedStyle(field).color, 4.5, `value "${field.value.slice(0, 30)}"`);
  }
  // Marks and outlines that alone say something: [selector, the property that
  // paints them, name]. A mark beside words that say the same is not here.
  const MARKS = [
    ['button:not(:has(span:not(.icon), b)) > .icon svg', 'color', 'icon of a button'],
    ['.row[aria-pressed="true"] > .icon svg, [aria-checked="true"] > .icon svg', 'color', 'tick of a choice'],
    // The edge of the track, which is its outline when it has one.
    ['.knob', 'edge', 'track of a switch'],
    ['.plan .distance.bad line', 'stroke', 'line of a distance too short'],
    ['.plan .table.free:not(.bad) .top', 'stroke', 'outline of a free table'],
    ['.plan .zone rect:not(.casing)', 'stroke', 'outline of a free zone'],
    ['.art .chair.head.off', 'stroke', 'outline of a head seat'],
    ['.time-line', 'stroke', 'line of the time'],
  ];
  for (const [selector, property, what] of MARKS)
    for (const element of document.querySelectorAll(selector)) {
      if (!seen(element)) continue;
      element.setAttribute('data-mark', '');
      const box = element.getBoundingClientRect();
      // A line has no width of its own.
      const wide = { left: box.left - 2, top: box.top - 2, width: box.width + 4, height: box.height + 4 };
      const style = getComputedStyle(element);
      const edge = style.outlineStyle === 'none' ? style.backgroundColor : style.outlineColor;
      // A wider line painted under another one, which parts it from the ground.
      const under = element.parentElement.querySelector(':scope > .casing');
      under?.setAttribute('data-mark', '');
      const casing = under ? getComputedStyle(under).stroke : undefined;
      add(element, wide, property === 'edge' ? edge : style[property], 3, what, true, casing);
    }
  return items;
}

/** The contrast of each item against what is painted under it. */
export async function ratios({ items, text, marks }) {
  const load = async (data) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    return (x, y) => context.getImageData(x, y, 1, 1).data;
  };
  const under = { text: await load(text), mark: await load(marks) };
  const luminance = ([r, g, b]) => {
    const [x, y, z] = [r, g, b].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * x + 0.7152 * y + 0.0722 * z;
  };
  const contrast = (one, other) => {
    const [hi, lo] = [luminance(one), luminance(other)].sort((m, n) => n - m);
    return (hi + 0.05) / (lo + 0.05);
  };
  return items.flatMap(({ what, least, mark, color: [r, g, b, a], casing, points }) => {
    const pixel = under[mark ? 'mark' : 'text'];
    const all = points.map(([x, y]) => {
      const back = pixel(x, y);
      const front = [r, g, b].map((v, i) => v * a + back[i] * (1 - a));
      // A casing that the line stands out from may be what stands out.
      const cased = casing[3] === 1 && contrast(front, casing) >= least ? contrast(casing, back) : 0;
      return { ratio: Math.max(contrast(front, back), cased), back: [...back].slice(0, 3) };
    });
    all.sort((m, n) => m.ratio - n.ratio);
    // A tenth of the points under a text may fall on an edge or a hairline; the
    // box of an outline takes in what it goes around, so its usual ground counts.
    const worst = all[Math.floor(all.length / (mark ? 2 : 10))];
    const hex = (c) => c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
    return worst.ratio < least - 0.05
      ? [`${what} ${worst.ratio.toFixed(2)} < ${least} (#${hex([r, g, b])} on #${hex(worst.back)})`]
      : [];
  });
}

export async function faint(page) {
  const styles = await page.addStyleTag({ content: MEASURING });
  const items = await page.evaluate(collect);
  const shot = async (css) => {
    const style = await page.addStyleTag({ content: css });
    const data = await page.screenshot({ animations: 'disabled' });
    await style.evaluate((e) => e.remove());
    return data.toString('base64');
  };
  const text = await shot(`* { -webkit-text-fill-color: transparent !important; text-shadow: none !important; }
    ::placeholder { color: transparent !important; } svg text { fill-opacity: 0 !important; }`);
  const marks = await shot(`[data-mark] { visibility: hidden !important; }`);
  await styles.evaluate((e) => e.remove());
  return [...new Set(await page.evaluate(ratios, { items, text, marks }))];
}

/**
 * The controls a person can use now: those of what lies on top. Each gets
 * data-control with its number and a description.
 */
export function controls() {
  const top = document.querySelector('dialog.confirm[open], .menu, .text-page') ?? document.body;
  const all = top.querySelectorAll(
    'button, a[href], input, select, textarea, [role="slider"], [tabindex]:not([tabindex="-1"])',
  );
  return [...all]
    .filter(
      (e) =>
        e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
        !e.closest('[inert], :disabled, .sr-only') &&
        e.getBoundingClientRect().width > 1,
    )
    .map((e, i) => {
      e.dataset.control = i;
      const name = e.getAttribute('aria-label') || e.closest('label')?.textContent || e.textContent;
      return { i, name: `${e.localName} "${name.trim().slice(0, 30)}"`, table: !!e.closest('.plan') };
    });
}

/**
 * Scrolls what a finger can scroll until the element is in the middle, then
 * says whether it is on top at its center, and how far around it a touch still
 * reaches it.
 */
export function reach(i) {
  const e = document.querySelector(`[data-control="${i}"]`);
  for (let box = e.parentElement; box; box = box.parentElement) {
    const style = getComputedStyle(box);
    const by = (axis, size, client) => /auto|scroll/.test(style[axis]) && box[size] > box[client];
    const at = e.getBoundingClientRect();
    const around = box.getBoundingClientRect();
    if (by('overflowY', 'scrollHeight', 'clientHeight'))
      box.scrollTop += at.top + at.height / 2 - around.top - around.height / 2;
    if (by('overflowX', 'scrollWidth', 'clientWidth'))
      box.scrollLeft += at.left + at.width / 2 - around.left - around.width / 2;
  }
  const at = e.getBoundingClientRect();
  const x = at.left + at.width / 2;
  const y = at.top + at.height / 2;
  // A label passes its touches on to its field.
  const own = [e, ...(e.labels ?? [])];
  const hits = (dx, dy) => {
    const hit = document.elementFromPoint(x + dx, y + dy);
    return !!hit && own.some((o) => o === hit || o.contains(hit));
  };
  const square = (w, h) => [hits(-w, 0), hits(w, 0), hits(0, -h), hits(0, h)].every(Boolean);
  /** No other control within the 44 px a finger needs. */
  const alone = () =>
    [-21.5, 0, 21.5].every((dx) =>
      [-21.5, 0, 21.5].every((dy) => {
        const other = document.elementFromPoint(x + dx, y + dy)?.closest('[data-control], button, input, select');
        return !other || own.includes(other) || other.dataset.control === undefined;
      }),
    );
  // What a phone sheet lies over is reached by closing it.
  const covered = [-21.5, 0, 21.5].some((dy) => {
    const over = document.elementFromPoint(x, y + dy)?.closest('.sheet.panel');
    return !!over && !over.contains(e);
  });
  return {
    covered,
    on: hits(0, 0),
    large: square(21.5, 21.5),
    small: square(19.5, 16.5) && alone(),
    box: `${Math.round(at.width)}x${Math.round(at.height)}`,
  };
}

export async function outOfReach(page) {
  const failures = [];
  // The plan and its tables are reached by moving the view.
  for (const { i, name, table } of await page.evaluate(controls)) {
    if (table) continue;
    const { on, covered } = await page.evaluate(reach, i);
    if (!on && !covered) failures.push(`cannot be reached: ${name}`);
  }
  return failures;
}

export async function smallTargets(page) {
  const failures = [];
  // The tables and the drawing are as large as the person zooms them.
  for (const { i, name, table } of await page.evaluate(controls)) {
    if (table) continue;
    const { on, covered, large, small, box } = await page.evaluate(reach, i);
    if (on && !covered && !large && !small) failures.push(`small target: ${name}, ${box}`);
  }
  return failures;
}

/** Text cut by a box that nobody can scroll, or written over other text. */
export function cutText() {
  const found = [];
  // A name written by a person is shortened with an ellipsis.
  const names = '.evening-name b, .evening-capsule b, .booking-text b, .evening-name-text, .times .who';
  const top = document.querySelector('dialog.confirm[open], .menu, .text-page') ?? document.body;
  const walker = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement;
    const text = node.textContent.trim();
    if (!text || element.closest(`svg, style, script, option, .sr-only, .compact .evening-state, [inert], ${names}`))
      continue;
    if (!element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const at of range.getClientRects()) {
      // Lines of the shell's own floating controls that lie on each other.
      const floating = element.closest('.top-row > *, .rooms:not(.away)');
      if (floating) {
        const hit = document.elementFromPoint(at.left + Math.min(at.width / 2, 20), at.top + at.height * 0.6);
        const over = hit?.closest('.top-row > *, .rooms');
        if (over && over !== floating) found.push(`text covered: "${text.slice(0, 30)}"`);
      }
      const scrolls = { x: false, y: false };
      for (let box = element; box && box !== document.documentElement; box = box.parentElement) {
        const style = getComputedStyle(box);
        const around = box.getBoundingClientRect();
        const lost = (axis, from, to) =>
          !scrolls[axis] &&
          /hidden|clip/.test(style['overflow' + axis.toUpperCase()]) &&
          (at[from] < around[from] - 2 || at[to] > around[to] + 2);
        if (lost('x', 'left', 'right') || lost('y', 'top', 'bottom')) {
          found.push(`text cut: "${text.slice(0, 30)}" by .${box.getAttribute('class')}`);
          break;
        }
        for (const axis of ['x', 'y']) scrolls[axis] ||= /auto|scroll/.test(style['overflow' + axis.toUpperCase()]);
      }
      if (!scrolls.x && (at.left < -2 || at.right > innerWidth + 2))
        found.push(`off the screen: "${text.slice(0, 30)}"`);
    }
  }
  return [...new Set(found)];
}

/** What still moves or lets through for a person who asked it not to. */
export function unrespected() {
  const found = [];
  for (const element of document.querySelectorAll('body, body *')) {
    for (const pseudo of [null, '::before', '::after']) {
      const style = getComputedStyle(element, pseudo);
      if (pseudo && style.content === 'none') continue;
      const moves = (list) => list.split(', ').some((d) => parseFloat(d) > 0);
      const where = `${element.localName}.${element.getAttribute('class')}${pseudo ?? ''}`;
      if (moves(style.transitionDuration) || (style.animationName !== 'none' && moves(style.animationDuration)))
        found.push(`still moves: ${where}`);
    }
    if (element.matches('.glass, .legend, .menu') && element.checkVisibility()) {
      const style = getComputedStyle(element);
      const alpha = /(?:\/|rgba\([^)]*,)\s*([\d.]+)(%?)\)$/.exec(style.backgroundColor);
      const opaque = !alpha || alpha[1] / (alpha[2] ? 100 : 1) >= 0.95;
      if (style.backdropFilter !== 'none' || !opaque)
        found.push(`still glass: .${element.getAttribute('class')} ${style.backgroundColor}`);
    }
  }
  return [...new Set(found)];
}

/** Controls that Tab never reaches, in a group the arrows do not walk either. */
export async function unreached(page) {
  const all = await page.evaluate(controls);
  const reached = new Set();
  const group = () => {
    const e = document.activeElement;
    const within = e.closest('[role="radiogroup"], [role="tablist"], [role="menu"]');
    const list = within ? within.querySelectorAll('[data-control]') : [e];
    return [...list].map((x) => x.dataset.control).filter((n) => n !== undefined);
  };
  // A menu is walked with the arrows alone.
  if (await page.locator('.menu').count()) for (const n of await page.evaluate(group)) reached.add(+n);
  else {
    await page.evaluate(() => document.activeElement?.blur());
    for (let i = 0; i < all.length + 15; i++) {
      await page.keyboard.press('Tab');
      for (const n of await page.evaluate(group)) reached.add(+n);
    }
  }
  return all.filter((c) => !reached.has(c.i)).map((c) => `Tab does not reach ${c.name}`);
}
