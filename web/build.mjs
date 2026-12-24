// Costruisce web/dist/index.html (il simulatore) e web/dist/config.html (la
// configurazione dell'app Android): file unici con stile e codice dentro.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { workerDefine } from './planner-worker.mjs';

const here = dirname(fileURLToPath(import.meta.url));
// COVERAGE=1: codice leggibile con le mappe ai sorgenti, per misurare la copertura nel browser.
const coverage = process.env.COVERAGE === '1';
const src = join(here, 'src');
const dist = join(here, 'dist');
// The page is a single file: the font goes inside as a data URL, icons as text.
const loader = { '.woff2': 'dataurl', '.svg': 'text' };
const define = await workerDefine({ minify: !coverage });

/** Costruisce una pagina: modello HTML con stile e codice inseriti dentro. */
async function buildPage(dir, entry, out) {
  const [page, style, bundle] = await Promise.all([
    readFile(join(dir, 'page.html'), 'utf8'),
    build({ entryPoints: [join(dir, 'styles.css')], bundle: true, minify: true, loader, write: false }),
    build({
      entryPoints: [join(dir, entry)],
      bundle: true,
      minify: !coverage,
      sourcemap: coverage ? 'inline' : false,
      format: 'iife',
      target: 'es2022',
      legalComments: 'none',
      jsx: 'automatic',
      jsxImportSource: 'preact',
      loader,
      define,
      write: false,
    }),
  ]);
  const css = style.outputFiles[0].text.trim();
  const js = bundle.outputFiles[0].text.trim();
  if (/<\/script/i.test(js.replace(/\/\/# sourceMappingURL=.*$/m, '')) || /<\/style/i.test(css)) {
    throw new Error('closing tag inside inlined code');
  }
  const html = page.replace('/* STYLE */', () => css).replace('/* SCRIPT */', () => js);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, html);
  console.log(`${out} (${Math.round(html.length / 1024)} KB)`);
}

// Il simulatore e la pagina di configurazione dell'app Android.
await buildPage(src, join('ui', 'main.jsx'), join(dist, 'index.html'));
await buildPage(join(src, 'setup'), 'main.js', join(dist, 'config.html'));
