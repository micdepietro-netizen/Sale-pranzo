// The text page on its own: what it shows, copies and loads.
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import browserHelpers from '../browser.cjs';

const { launch } = browserHelpers;

const harness = `
import { render } from 'preact';
import { TextPage } from './TextPage.jsx';
window.show = (withLoad) => {
  window.closes = 0;
  const onLoad = withLoad ? async (text) => ((window.loaded = text), text === 'bad' ? 'Testo sbagliato' : undefined) : undefined;
  render(<TextPage title="Copia come testo" text={'a;1\\nb;2'} onLoad={onLoad} onClose={() => window.closes++} />, document.body);
};
`;

let browser;
let script;
before(async () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const out = await build({
    stdin: { contents: harness, resolveDir: path.join(here, '../../src/ui/controls'), loader: 'jsx' },
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    loader: { '.svg': 'text' },
  });
  script = out.outputFiles[0].text;
  browser = await launch();
});
after(async () => {
  await browser.close();
});

async function open(withLoad, clipboard = true) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.setContent('<!doctype html><body></body>');
  await page.evaluate((works) => {
    const writeText = async (text) => {
      if (!works) throw new Error('no clipboard');
      window.copied = text;
    };
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  }, clipboard);
  await page.addScriptTag({ content: script });
  await page.evaluate((load) => window.show(load), withLoad);
  return { page, context };
}

const field = (page) => page.getByRole('textbox', { name: 'Copia come testo' });
const button = (page, name) => page.getByRole('button', { name, exact: true });

test('shows the text, copies what is written and closes', async () => {
  const { page, context } = await open(false);
  assert.equal(await field(page).inputValue(), 'a;1\nb;2');
  assert.equal(await button(page, 'Carica dal testo').count(), 0);
  await button(page, 'Copia').click();
  await button(page, 'Copiato').waitFor();
  assert.equal(await page.evaluate(() => window.copied), 'a;1\nb;2');
  await button(page, 'Indietro').click();
  await field(page).press('Escape');
  assert.equal(await page.evaluate(() => window.closes), 2);
  await context.close();
});

test('without a clipboard it selects the text and says so', async () => {
  const { page, context } = await open(false, false);
  await button(page, 'Copia').click();
  assert.match(await page.getByRole('alert').textContent(), /Appunti non disponibili/);
  assert.equal(await field(page).evaluate((e) => e.value.slice(e.selectionStart, e.selectionEnd)), 'a;1\nb;2');
  await context.close();
});

test('loads what is written and shows the error it gets back', async () => {
  const { page, context } = await open(true);
  await field(page).fill('bad');
  await button(page, 'Carica dal testo').click();
  await page.getByRole('alert').getByText('Testo sbagliato').waitFor();
  assert.equal(await page.evaluate(() => window.loaded), 'bad');
  await field(page).fill('good');
  assert.equal(await page.getByRole('alert').textContent(), '');
  await context.close();
});
