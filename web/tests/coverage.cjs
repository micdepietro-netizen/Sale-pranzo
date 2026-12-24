// Copertura del codice nel browser durante i test della pagina.
// Attiva solo con COVERAGE=1; i dati vanno in coverage/ui e il rapporto
// lo genera ui-coverage.mjs alla fine.
const path = require('node:path');
const { CoverageReport } = require('monocart-coverage-reports');

const enabled = process.env.COVERAGE === '1';

const options = {
  name: 'Copertura interfaccia',
  outputDir: path.resolve(__dirname, '..', '..', 'coverage', 'ui'),
  entryFilter: (entry) => /\/(index|config)\.html$|\/app$/.test(entry.url),
  sourceFilter: (sourcePath) => sourcePath.includes('src/ui/') || sourcePath.endsWith('src/setup/main.js'),
};

/** Comincia a registrare il codice eseguito nella pagina. */
async function start(page) {
  if (enabled) await page.coverage.startJSCoverage({ resetOnNavigation: false });
}

/** Smette di registrare e conserva i dati per il rapporto. */
async function stop(page) {
  // A test that closes the page, as a person would, leaves nothing to read.
  if (!enabled || page.isClosed()) return;
  const data = await page.coverage.stopJSCoverage();
  await new CoverageReport(options).add(data);
}

module.exports = { enabled, options, start, stop };
