// Avvio del browser per i test della pagina. CHROMIUM_PATH permette di usare
// un Chromium già installato al posto di quello scaricato da Playwright.
const path = require('node:path');
const { chromium } = require('playwright');
const coverage = require('./coverage.cjs');

const APP = path.resolve(__dirname, '..', 'dist', 'index.html');

function launch() {
  return chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
}

/**
 * Apre l'app in un contesto nuovo, senza rete, e aspetta che la prima
 * disposizione sia finita. init è uno script da eseguire prima della pagina,
 * anche come [funzione, argomento]. Restituisce la pagina e gli errori raccolti.
 */
async function openApp(browser, { file = APP, viewport = { width: 1300, height: 1000 }, init } = {}) {
  const context = await browser.newContext({ viewport, timezoneId: 'Europe/Rome', locale: 'it-IT' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https?:/, (r) => r.abort());
  if (init) await page.addInitScript(...(Array.isArray(init) ? init : [init]));
  await coverage.start(page);
  const close = context.close.bind(context);
  context.close = async (...args) => {
    await coverage.stop(page);
    return close(...args);
  };
  await page.goto('file://' + file, { waitUntil: 'domcontentloaded' });
  await idle(page);
  return { page, context, errors };
}

/** Aspetta la fine dei calcoli in corso. */
function idle(page) {
  return page.waitForFunction(
    () => document.getElementById('busy').textContent === '' && document.querySelectorAll('#plan g[data-i]').length > 0,
    null,
    { timeout: 600000 },
  );
}

module.exports = { APP, launch, openApp, idle };
