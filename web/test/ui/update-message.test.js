import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DATA_FORMAT } from '../../src/sync/api.js';
import { updateMessage } from '../../src/ui/controls/updateMessage.js';

/** An app that goes through states, one for each look. */
function fakeApp(states = [], more = {}) {
  const calls = [];
  let started = false;
  return {
    calls,
    canUpdate: () => true,
    updateApp: () => {
      started = true;
      calls.push('update');
    },
    updateState: () => JSON.stringify(started && states.length ? states.shift() : { state: 'idle' }),
    allowInstall: () => calls.push('allow'),
    cancelUpdate: () => calls.push('cancel'),
    appVersion: () => 'Versione 4.0',
    ...more,
  };
}

function setup({ app, answers = [], protocol = 'http:' } = {}) {
  const asked = [];
  const notes = [];
  const gone = [];
  const timers = [];
  const location = {
    protocol,
    host: '100.64.0.5:8080',
    reload: () => gone.push('reload'),
    assign: (url) => gone.push(url),
  };
  const message = updateMessage({
    ask: async (q) => {
      asked.push(q);
      return answers.shift() ?? false;
    },
    app,
    location,
    say: (text) => notes.at(-1) !== text && notes.push(text),
    redraw: () => {},
    later: (fn) => timers.push(fn),
  });
  /** Lets the answers and the looks at the app go by. */
  const run = async () => {
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setImmediate(r));
      timers.shift()?.();
    }
  };
  return { message, asked, notes, gone, run };
}

test('in a browser the action loads the page again', async () => {
  const s = setup({ answers: [true] });
  assert.equal(s.message.info(), null);
  s.message.refused();
  await s.run();
  assert.equal(s.asked.length, 1);
  assert.equal(s.asked[0].action, 'Ricarica');
  assert.equal(s.asked[0].danger, undefined);
  assert.deepEqual(s.gone, ['reload']);
});

test('the message comes by itself once, and can be opened again', async () => {
  const s = setup();
  s.message.refused();
  await s.run();
  s.message.refused();
  await s.run();
  assert.equal(s.asked.length, 1);
  assert.deepEqual(s.gone, []);
  const info = s.message.info();
  assert.equal(info.refused, true);
  assert.match(info.why, /non accetta più/);
  assert.equal(info.action, 'Ricarica la pagina');
  s.message.open();
  await s.run();
  assert.equal(s.asked.length, 2);
});

test('in the app the action downloads, and shows how far it is', async () => {
  const app = fakeApp([
    { state: 'downloading', percent: 0 },
    { state: 'downloading', percent: 42 },
    { state: 'checking' },
    { state: 'confirm' },
    { state: 'installing' },
    { state: 'idle' },
  ]);
  const s = setup({ app, answers: [true] });
  s.message.refused();
  await s.run();
  assert.equal(s.asked[0].action, 'Aggiorna');
  assert.deepEqual(app.calls, ['update']);
  assert.ok(s.notes.includes('Scarico l’app nuova: 42%'));
  assert.ok(s.notes.some((n) => n.startsWith('Conferma')));
  assert.ok(s.notes.some((n) => n.startsWith('Installo')));
  assert.deepEqual(s.gone, []);
});

test('the permission is explained before the settings are opened', async () => {
  const app = fakeApp([{ state: 'permission' }, { state: 'permission' }, { state: 'idle' }]);
  const s = setup({ app, answers: [true, true] });
  s.message.refused();
  await s.run();
  assert.equal(s.asked.length, 2);
  assert.equal(s.asked[1].action, 'Apri impostazioni');
  assert.deepEqual(app.calls, ['update', 'allow']);
});

test('refusing the permission gives the update up', async () => {
  const app = fakeApp([{ state: 'permission' }, { state: 'permission' }]);
  const s = setup({ app, answers: [true, false] });
  s.message.refused();
  await s.run();
  assert.deepEqual(app.calls, ['update', 'cancel']);
});

test('an error says what happened and offers to try again', async () => {
  const app = fakeApp([{ state: 'failed', message: 'Non c’è abbastanza spazio.' }, { state: 'idle' }]);
  const s = setup({ app, answers: [true, true] });
  s.message.refused();
  await s.run();
  assert.equal(s.asked[1].text, 'Non c’è abbastanza spazio.');
  assert.equal(s.asked[1].action, 'Riprova');
  assert.deepEqual(app.calls, ['update', 'update']);
});

test('an update already under way is followed, not started again', async () => {
  const app = fakeApp([], { updateState: () => JSON.stringify({ state: 'installing' }) });
  const s = setup({ app });
  s.message.start();
  await s.run();
  assert.ok(s.notes.some((n) => n.startsWith('Installo')));
  assert.equal(s.asked.length, 0);
  assert.deepEqual(app.calls, []);
});

test('the trial app is never updated', async () => {
  const app = fakeApp([], { canUpdate: () => false });
  const s = setup({ app, answers: [true] });
  s.message.start();
  s.message.refused();
  await s.run();
  s.message.open();
  await s.run();
  assert.equal(s.asked.length, 0);
  assert.deepEqual(app.calls, []);
  const info = s.message.info();
  assert.equal(info.action, null);
  assert.match(info.why, /prova/);
});

test('the app of v3.0.1 gets the new one through the browser of the device', async () => {
  const app = { appVersion: () => 'Versione 3.0.1' };
  const s = setup({ app, answers: [true] });
  s.message.start();
  await s.run();
  assert.equal(s.asked.length, 1);
  assert.equal(s.asked[0].title, 'Aggiorna l’app');
  // Not the address the old app knows as its server, or it would not leave it.
  assert.deepEqual(s.gone, ['http://app@100.64.0.5:8080/simulatore-sale.apk']);
  // Not refused: what Altro says of the connection stays.
  assert.equal(s.message.info().refused, false);
  assert.equal(s.message.info().action, 'Aggiorna l’app');
});

test('a browser and a current app are offered nothing at the start', async () => {
  for (const app of [undefined, fakeApp()]) {
    const s = setup({ app });
    s.message.start();
    await s.run();
    assert.equal(s.asked.length, 0);
    assert.equal(s.message.info(), null);
  }
});

test('the progress stays until the update ends, without being said again', async () => {
  const app = fakeApp([{ state: 'installing' }, { state: 'installing' }, { state: 'idle' }]);
  const s = setup({ app, answers: [true] });
  s.message.refused();
  await s.run();
  assert.match(s.asked[0].text, /Alla fine l’app si chiude: riaprila\.$/);
  assert.deepEqual(s.notes, ['Installo l’app nuova…', '']);
});

test('an app older than the page it shows is offered the update', async () => {
  const app = fakeApp([], { dataFormat: () => DATA_FORMAT - 1 });
  const s = setup({ app, answers: [false] });
  s.message.start();
  await s.run();
  assert.equal(s.asked.length, 1);
  assert.equal(s.asked[0].action, 'Aggiorna');
  assert.equal(s.asked[0].title, 'Aggiorna l’app');
  assert.doesNotMatch(s.asked[0].text, /non accetta/);
  // The server takes this page: nothing is said of changes that stay here.
  assert.deepEqual(s.message.info(), {
    refused: false,
    why: 'C’è un’app nuova da installare.',
    action: 'Aggiorna l’app',
  });
});

test('an app of the same format as the page is offered nothing', async () => {
  const s = setup({ app: fakeApp([], { dataFormat: () => DATA_FORMAT }) });
  s.message.start();
  await s.run();
  assert.equal(s.asked.length, 0);
  assert.equal(s.message.info(), null);
});

test('the app is looked at only after a pause', async () => {
  let looks = 0;
  const app = fakeApp([], { updateState: () => (looks++, JSON.stringify({ state: 'installing' })) });
  const s = setup({ app });
  s.message.start();
  await s.run();
  // One look to see that an update is under way, then one for each timer.
  assert.ok(looks <= 52, `${looks} looks for 50 timers`);
});
