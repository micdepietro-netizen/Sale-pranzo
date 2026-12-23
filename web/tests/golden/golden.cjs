// Golden tests: run every scenario against an app page and either record
// the results (--record) or compare them with the recorded ones.
// Usage: node golden.cjs <path to index.html> [--record] [--only <part of a scenario name>]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { APP, launch } = require('../browser.cjs');
const scenarios = require('./scenarios.cjs');

const page = process.argv[2] && !process.argv[2].startsWith('--') ? path.resolve(process.argv[2]) : APP;
const record = process.argv.includes('--record');
const onlyAt = process.argv.indexOf('--only');
const only = onlyAt > 0 ? process.argv[onlyAt + 1] : null;
const dir = path.join(__dirname, 'results');

/** Stessi dati, qualunque sia la formattazione del file. */
function sameData(a, b) {
  try {
    assert.deepStrictEqual(a, JSON.parse(JSON.stringify(b)));
    return true;
  } catch {
    return false;
  }
}

(async () => {
  fs.mkdirSync(dir, { recursive: true });
  const browser = await launch();
  let failed = 0;
  for (const s of scenarios.filter((x) => !only || x.name.includes(only))) {
    const ctx = await browser.newContext({
      viewport: { width: 1300, height: 1000 },
      timezoneId: 'Europe/Rome',
      locale: 'it-IT',
    });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.route(/^https?:/, (r) => r.abort());
    await p.goto('file://' + page, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(
      () =>
        document.getElementById('busy').textContent === '' && document.querySelectorAll('#plan g[data-i]').length > 0,
      null,
      { timeout: 600000 },
    );
    const t0 = Date.now();
    const got = await s.run(p);
    const ms = Date.now() - t0;
    await ctx.close();
    if (errors.length) {
      console.log(`✗ ${s.name}: page errors ${errors.join('; ')}`);
      failed++;
      continue;
    }
    const file = path.join(dir, s.name + '.json');
    const text = JSON.stringify(got, null, 2) + '\n';
    if (record) {
      fs.writeFileSync(file, text);
      console.log(`● ${s.name} recorded (${ms} ms)`);
    } else if (!fs.existsSync(file)) {
      console.log(`✗ ${s.name}: no recorded result`);
      failed++;
    } else if (!sameData(JSON.parse(fs.readFileSync(file, 'utf8')), got)) {
      fs.writeFileSync(file.replace(/\.json$/, '.actual.json'), text);
      console.log(`✗ ${s.name}: differs from the recorded result (see ${s.name}.actual.json)`);
      failed++;
    } else {
      console.log(`✓ ${s.name} (${ms} ms)`);
    }
  }
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
