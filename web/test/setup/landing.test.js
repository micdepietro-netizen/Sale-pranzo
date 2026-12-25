// The first page of the server is one file on its own, so it repeats the colors of the app.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const tokens = read('../../src/ui/styles/tokens.css');
const page = read('../../../server/internal/web/assets/landing.html').replace(/url\(data:[^)]*\)/g, '');

/** The variables of the first :root rule. */
const variables = (css) =>
  Object.fromEntries(
    [...css.match(/:root \{([^}]*)\}/)[1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [
      name,
      value.replace(/\s+/g, ' '),
    ]),
  );

test('the first page of the server has the colors and corners of the app', () => {
  const app = variables(tokens);
  const own = Object.entries(variables(page)).filter(([name]) => name !== 'edge' && name !== 'out');
  assert.ok(own.length > 10);
  for (const [name, value] of own) assert.equal(value, app[name], '--' + name);
});

test('its other colors are only those of the browser bar, the ground of the app', () => {
  const [, light, dark] = variables(tokens).ground.match(/light-dark\((#\w+), (#\w+)\)/);
  const rest = page.replace(/:root \{[^}]*\}/, '');
  assert.deepEqual(rest.match(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(/gi), [light, dark]);
});

test('it asks nothing of other addresses', () => {
  assert.doesNotMatch(page, /(?:src|href)="(?!\/)|url\(|@import|https?:/);
});
