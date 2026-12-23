// Costruisce web/dist/index.html: un file unico con stile e codice dentro,
// come serve all'app Android, al server e alla versione web.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
// COVERAGE=1: codice leggibile con le mappe ai sorgenti, per misurare la copertura nel browser.
const coverage = process.env.COVERAGE === '1';
const src = join(here, 'src');
const out = join(here, 'dist', 'index.html');

const [page, style, bundle] = await Promise.all([
  readFile(join(src, 'page.html'), 'utf8'),
  build({ entryPoints: [join(src, 'styles.css')], bundle: true, minify: true, write: false }),
  build({
    entryPoints: [join(src, 'ui', 'main.js')],
    bundle: true,
    minify: !coverage,
    sourcemap: coverage ? 'inline' : false,
    format: 'iife',
    target: 'es2022',
    legalComments: 'none',
    write: false,
  }),
]);

const css = style.outputFiles[0].text.trim();
const js = bundle.outputFiles[0].text.trim();
if (/<\/script/i.test(js.replace(/\/\/# sourceMappingURL=.*$/m, '')) || /<\/style/i.test(css))
  throw new Error('closing tag inside inlined code');
const html = page.replace('/* STYLE */', () => css).replace('/* SCRIPT */', () => js);
await mkdir(dirname(out), { recursive: true });
await writeFile(out, html);
console.log(`${out} (${Math.round(html.length / 1024)} KB)`);
