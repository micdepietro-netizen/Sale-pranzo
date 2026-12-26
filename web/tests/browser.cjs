// Avvio del browser per i test della pagina. CHROMIUM_PATH permette di usare
// un Chromium già installato al posto di quello scaricato da Playwright.
const path = require('node:path');
const { chromium } = require('playwright');
const coverage = require('./coverage.cjs');

const APP = path.resolve(__dirname, '..', 'dist', 'index.html');
/** Where the page is said to be: no server answers there, the tests do. */
const WEB = 'http://localhost:9/index.html';

/**
 * The app opens on Live, and most tests start elsewhere: at every load goes, as
 * soon as the page is drawn, to the section its saved state names, or else to
 * Pianta. The app writes "live" over that name, so it is read just before the
 * first write. The storage is never touched as the document starts: on a file
 * page a state written just before a reload is then often lost.
 */
function leaveLive() {
  // Where the Android app sends what waits, a click of the test would count as
  // work of a person: the page stays as it opens.
  if (location.hash === '#send') return;
  const sections = { layout: 'plan', sim: 'evening', bookings: 'bookings', evening: 'evening', more: 'more' };
  let to = 'plan';
  const note = (state) => {
    if (state === null) return;
    try {
      const { section, tab } = JSON.parse(state);
      const name = section ?? tab;
      if (name !== 'live') to = sections[name] ?? 'plan';
    } catch {
      // Not a saved state: nothing is named.
    }
  };
  const { setItem } = Storage.prototype;
  let first = true;
  Storage.prototype.setItem = function (key, value) {
    if (key === 'simSale2') {
      if (first) note(this.getItem(key));
      first = false;
      note(value);
    }
    return setItem.call(this, key, value);
  };
  const watch = new MutationObserver(() => {
    const tab = document.getElementById('tab-' + to);
    if (!tab) return;
    watch.disconnect();
    Storage.prototype.setItem = setItem;
    tab.click();
  });
  watch.observe(document, { childList: true, subtree: true });
}

/**
 * The sheet of a phone stopped at 80% of the page, which left a strip of plan
 * over it. For the tests of how the view shows the touched table in that strip:
 * how high the sheet rises now is in sheetheight.test.js.
 */
function shortSheet() {
  const add = () => {
    const style = document.createElement('style');
    style.textContent = '.shell:not(.wide) .panel { max-height: 80% }';
    document.documentElement.append(style);
  };
  if (document.documentElement) return add();
  new MutationObserver((_, watch) => {
    if (!document.documentElement) return;
    watch.disconnect();
    add();
  }).observe(document, { childList: true });
}

/**
 * A fade that follows the scroll of a sheet is an animation that never ends:
 * the waits of the tests are for those that take time.
 */
function timedAnimations() {
  const all = Document.prototype.getAnimations;
  Document.prototype.getAnimations = function () {
    return all.call(this).filter((a) => a.timeline === this.timeline);
  };
}

/**
 * A sheet of a phone rises and falls in 0.2 s, which the tests do not wait for,
 * unless they ask for sheetMotion: see tablecard.test.js.
 */
function stillSheets() {
  const add = () => {
    const style = document.createElement('style');
    style.textContent = '.shell .rising { animation: none !important } .sheet-leaving { display: none !important }';
    document.documentElement.append(style);
  };
  if (document.documentElement) return add();
  new MutationObserver((_, watch) => {
    if (!document.documentElement) return;
    watch.disconnect();
    add();
  }).observe(document, { childList: true });
}

/** Every context leaves Live, unless stayOnLive asks for the app as it opens. */
async function launch() {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async ({ stayOnLive, sheetMotion, ...options } = {}) => {
    const context = await newContext(options);
    if (browser.shortSheet) await context.addInitScript(shortSheet);
    if (!stayOnLive) await context.addInitScript(leaveLive);
    await context.addInitScript(timedAnimations);
    if (!sheetMotion) await context.addInitScript(stillSheets);
    return context;
  };
  return browser;
}

/**
 * Apre l'app (il file, o url se viene da un server) in un contesto nuovo,
 * senza altra rete, e aspetta che la prima
 * disposizione sia finita. init è uno script da eseguire prima della pagina,
 * anche come [funzione, argomento]. routes adds page routes before the page loads,
 * device adds browser context options such as hasTouch or colorScheme. With
 * live the app stays on Live, as it opens. The file comes from a web
 * address: this browser finds the storage of a file page empty after one reload
 * out of six. With allow, or web: false, it is a file, as the copy inside the
 * Android app is.
 * Restituisce la pagina e gli errori raccolti.
 */
async function openApp(
  browser,
  {
    file = APP,
    url,
    allow,
    viewport = { width: 1300, height: 1000 },
    init,
    routes,
    device,
    live,
    web = !url && !allow,
  } = {},
) {
  const context = await browser.newContext({
    viewport,
    timezoneId: 'Europe/Rome',
    locale: 'it-IT',
    ...device,
    stayOnLive: live,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Niente rete, salvo il server della prova (quello della pagina, o allow).
  const allowed = url || allow ? new URL(url || allow).origin : null;
  await page.route(/^https?:/, (r) => (allowed && r.request().url().startsWith(allowed) ? r.continue() : r.abort()));
  if (web) await page.route(WEB, (r) => r.fulfill({ path: file, contentType: 'text/html; charset=utf-8' }));
  if (init) await page.addInitScript(...(Array.isArray(init) ? init : [init]));
  await routes?.(page);
  await coverage.start(page);
  const close = context.close.bind(context);
  context.close = async (...args) => {
    await coverage.stop(page);
    return close(...args);
  };
  await page.goto(url || (web ? WEB : 'file://' + file), { waitUntil: 'domcontentloaded' });
  await idle(page);
  return { page, context, errors };
}

/**
 * Aspetta la fine dei calcoli in corso. And, on Pianta, its drawing: a section
 * gone to after the opening is measured a frame later, and is empty until then.
 */
function idle(page) {
  return page.waitForFunction(
    () => {
      const plan = document.querySelector('#section-plan:not([hidden]) .plan-section');
      return (
        !document.documentElement.hasAttribute('data-busy') &&
        document.getElementById('app').childElementCount > 0 &&
        !(plan?.clientWidth && !plan.querySelector(':scope > .plan'))
      );
    },
    null,
    { timeout: 600000 },
  );
}

/** Real touches: points are {x, y, id}. */
async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = async (type, points = []) => {
    const touchPoints = points.map((p) => ({ id: 1, ...p }));
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  };
  return {
    start: (...points) => send('touchStart', points),
    move: (...points) => send('touchMove', points),
    end: (...points) => send('touchEnd', points),
    cancel: () => send('touchCancel'),
    async tap(p) {
      await send('touchStart', [p]);
      await send('touchEnd');
    },
    /** Two taps close together: the events are queued at once, not one by one. */
    async doubleTap(p) {
      await Promise.all([send('touchStart', [p]), send('touchEnd'), send('touchStart', [p]), send('touchEnd')]);
    },
    async drag(from, to, steps = 6) {
      await send('touchStart', [from]);
      for (let i = 1; i <= steps; i++) {
        await send('touchMove', [
          { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps },
        ]);
      }
      await send('touchEnd');
    },
  };
}

/** Opens the card of a table as a person does with a mouse; with fingers, doubleTap(). */
const openCard = (table, options) => table.dblclick(options);

/**
 * "Disponi i tavoli" needs the number of tables and does nothing without it:
 * writes it in the saved evening and loads the page again.
 */
async function giveStock(page, stock = 70) {
  await page.evaluate((n) => {
    const state = JSON.parse(localStorage.getItem('simSale2'));
    state.sim.stock = n;
    localStorage.setItem('simSale2', JSON.stringify(state));
  }, stock);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await idle(page);
}

/** Waits for the search of "Disponi i tavoli" to end and keeps the plan shown. */
async function keepPlan(page) {
  await page.getByText('Cerco altre proposte').waitFor({ state: 'detached', timeout: 120000 });
  const keep = page.getByRole('button', { name: /^Tieni/ });
  if (await keep.count()) await keep.click();
}

module.exports = { APP, launch, openApp, idle, fingers, openCard, giveStock, keepPlan };
