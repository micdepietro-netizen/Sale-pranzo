// An evening of 24/12 on the tables of the sample: groups at their times, some
// tables used twice, one group past its time. It is now 21:10.
const { openApp } = require('../browser.cjs');

const PHONE = { viewport: { width: 412, height: 892 }, device: { hasTouch: true, isMobile: true } };
const TABLET = { viewport: { width: 1280, height: 800 }, device: { hasTouch: true, isMobile: true } };
const NOW = '2026-12-24T21:10:00+01:00';

/** By reservation id of the sample: name, time, minutes, people and marks. */
const GROUPS = {
  1: ['Riva', '19:30', 120, 4],
  2: ['Ferri', '19:30', 120, 10],
  3: ['Giordano', '21:00', 120, 9],
  4: ['Marino', '21:40', 120, 8],
  5: ['Bruno', '21:45', 120, 6],
  6: ['Ricci', '20:45', 120, 5],
  7: ['Rizzo', '20:30', 120, 3],
  8: ['Villa', '20:30', 120, 4],
  9: ['Romano', '20:45', 150, 10],
  10: ['Greco', '19:30', 120, 3],
  11: ['Lombardi', '20:30', 180, 9],
  12: ['Mariani', '20:30', 180, 9],
  13: ['Leone', '20:30', 180, 8],
  14: ['Santoro', '20:30', 150, 14],
  15: ['Conti', '22:00', 120, 7],
  16: ['Testa', '19:30', 90, 4],
  17: ['Colombo', '19:30', 75, 6, { arr: 1170 }],
};
/** Who sits after whom at the same table: [group of the sample, when it takes over, group]. */
const AFTER = [
  [2, 1310, { id: 18, n: 'Neri', t: '22:00', d: 90, p: 10 }],
  [17, 1290, { id: 19, n: 'Gallo', t: '21:50', d: 90, p: 5 }],
];

let sample;
/** The state the app saves at its first opening. */
async function sampleState(browser) {
  if (!sample) {
    const { page, context } = await openApp(browser);
    sample = await page.evaluate(() => localStorage.getItem('simSale2'));
    await context.close();
  }
  return JSON.parse(sample);
}

async function timedState(browser, { date = '2026-12-24' } = {}) {
  const state = await sampleState(browser);
  delete state.fresh;
  state.name = '24/12';
  state.sim = { ...state.sim, ...(date && { date }), reset: 20 };
  state.res = state.res.map((r) => {
    const [n, t, d, p, marks] = GROUPS[r.id];
    return { ...r, n, t, d, p, ...marks };
  });
  state.tables.forEach((t) => {
    t.pp = Math.min(t.pp, GROUPS[t.p][3]);
    if (t.p === 14) t.lock = 1;
  });
  for (const [first, at, res] of AFTER) {
    const table = state.tables.find((t) => t.p === first);
    table.e = at;
    state.tables.push({ ...table, p: res.id, pp: res.p, s: at, e: undefined });
    state.res.push({ ...res, r: '', sh: 'A' });
  }
  state.nid = 20;
  return state;
}

/** Opens the app on that state with the clock at `now`; its section is Pianta. */
async function openTimed(browser, { state, now = NOW, ...options } = PHONE) {
  const saved = JSON.stringify(state ?? (await timedState(browser)));
  return openApp(browser, {
    ...options,
    // Once only: a reload keeps what the page saved.
    init: [(s) => localStorage.getItem('simSale2') || localStorage.setItem('simSale2', s), saved],
    routes: (page) => page.clock.install({ time: new Date(now) }),
  });
}

/** The point of the chart at a minute: its line keeps 10 pixels from the sides. */
async function chartPoint(slider, minute) {
  const [box, from, to] = await Promise.all([
    slider.boundingBox(),
    slider.getAttribute('aria-valuemin'),
    slider.getAttribute('aria-valuemax'),
  ]);
  return { x: box.x + 10 + ((minute - from) / (to - from)) * (box.width - 20), y: box.y + box.height - 20 };
}

/** Takes the line of the chart and lets it go `off` pixels from a minute. */
async function dragTo(page, slider, minute, off = 0) {
  const start = await chartPoint(slider, +(await slider.getAttribute('aria-valuenow')));
  const end = await chartPoint(slider, minute);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x + off, end.y, { steps: 8 });
  await page.mouse.up();
}

module.exports = { PHONE, TABLET, NOW, timedState, openTimed, chartPoint, dragTo };
