// A server that cannot write its file says so, and the page asks again until
// what it shows is in the file.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';
import sharing from './sharing.cjs';

const { launch, openApp } = browserHelpers;
const { buildServer, startServer } = serverHelpers;
const { at, choose, connect, openShared, share, until } = sharing;

let browser;
let build;
let server;
before(async () => {
  build = buildServer();
  server = await startServer(build);
  browser = await launch();
});
after(async () => {
  await browser.close();
  await server.stop();
});

const file = () => path.join(build.data, 'serate.json');
const onFile = () => JSON.parse(fs.readFileSync(file(), 'utf8')).serate.prova.doc;

test('a write that fails: nothing is taken as kept until it is in the file', async () => {
  const a = await openApp(browser, { url: server.url + '/app' });
  const b = await openApp(browser, { url: server.url + '/app' });
  await connect(a.page, 'Anna', 'Tablet');
  await share(a.page, 'prova');
  await connect(b.page, 'Marco', 'Telefono');
  await openShared(b.page, 'prova');
  const table = await at(a.page, 'Q2');

  // A folder where the temporary file goes: nothing can be written.
  fs.mkdirSync(file() + '.tmp');
  const refused = a.page.waitForResponse((r) => r.url().endsWith('/api/ops') && r.status() === 503);
  await choose(a.page, 'Q2');
  await a.page.keyboard.press('Shift+ArrowRight');
  await refused;
  // The others have it at once; the file is as before.
  const moved = (s, m) => s.tables.find((t) => t.id === m.id)?.x === m.x + 25;
  await until(b.page, moved, table);
  assert.equal(onFile().t[table.id].x, table.x);

  fs.rmdirSync(file() + '.tmp');
  // The page reads the evening again, and is answered once it is in the file.
  const answered = await a.page.waitForResponse((r) => r.url().includes('/api/serata?') && r.status() === 200, {
    timeout: 30000,
  });
  assert.equal((await answered.json()).doc.t[table.id].x, table.x + 25);
  assert.equal(onFile().t[table.id].x, table.x + 25);
  await until(a.page, moved, table);
  // The browser reports the 503 in the console: nothing else went wrong.
  for (const app of [a, b]) {
    assert.deepEqual(
      app.errors.filter((e) => !String(e).includes('503')),
      [],
    );
    await app.context.close();
  }
});
