// What the tests of the Android app share: the fake bridges and the copy inside the app.
import path from 'node:path';
import { after, before } from 'node:test';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';

const { APP, launch } = browserHelpers;
const { PIN, buildServer, startServer } = serverHelpers;

/** The browser of the test file that asks for it, closed after its tests. */
export let browser;

export let build;
export let server;

/** The browser and a real server for the whole test file. */
export function useServer() {
  before(async () => {
    build = buildServer();
    server = await startServer(build);
    browser = await launch();
  });
  after(async () => {
    await browser.close();
    await server.stop();
  });
}

export const CONFIG = path.join(path.dirname(APP), 'config.html');

export const calls = (page) => page.evaluate(() => window.__calls);

/** The bridge of an app that remembers whether changes are waiting. */
export function newBridge(stored) {
  window.__calls = [];
  window.AndroidApp = {
    config: () => JSON.stringify(stored),
    waitingChanges: (yes) => window.__calls.push(['waitingChanges', yes]),
    reloadFromServer: () => window.__calls.push(['reloadFromServer']),
    canUpdate: () => true,
    updateApp: () => window.__calls.push(['updateApp']),
    updateState: () => JSON.stringify({ state: 'idle' }),
    openSettings: () => {},
    print: () => {},
  };
}

export const onServer = async (spare, name, path = '') =>
  (
    await (
      await fetch(`${spare.url}/api/serata?name=${name}${path}`, { headers: { 'x-pin': PIN, 'x-format': '2' } })
    ).json()
  ).doc;

/** A server that has moved on to a newer data format: all but the ping is refused. */
export const refusing = (page) =>
  page.route(/\/api\/(?!ping)/, (r) =>
    r.fulfill({
      status: 426,
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type,x-pin,x-format' },
      json: { error: 'Questa versione è vecchia e il server non la accetta più.' },
    }),
  );
