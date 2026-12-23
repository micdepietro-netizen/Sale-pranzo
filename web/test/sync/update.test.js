import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ServerError } from '../../src/sync/api.js';
import { CHECK_LIMIT_MS, INSTALL_LIMIT_MS, POLL_MS, SILENCE_MS, Updates, view } from '../../src/sync/update.js';

const answer = (status = null, version = 'v3.0.1') => ({ version, status });
const state = (name, at, extra = {}) => ({ state: name, at, version: 'v3.0.1', latest: 'v3.0.2', error: '', ...extra });
const down = new ServerError(0, 'Server non raggiungibile.');
const settle = () => new Promise((r) => setImmediate(r));

/** A server that gives the queued answers (the last one forever) and a clock moved by hand. */
function setup(...replies) {
  const server = { replies, posts: [], post: null, ping: { version: 'v3.0.1' } };
  const give = (r) => (r instanceof Error ? Promise.reject(r) : Promise.resolve(r));
  const api = {
    update: () => give(server.replies.length > 1 ? server.replies.shift() : server.replies[0]),
    askUpdate: (action) => {
      server.posts.push(action);
      return give(server.post ?? { ok: true });
    },
    ping: () => give(server.ping),
  };
  const clock = { time: 0, timer: null, changes: 0 };
  const updates = new Updates({
    api,
    onChange: () => clock.changes++,
    later: (fn, ms) => (clock.timer = { fn, ms }),
    cancel: () => (clock.timer = null),
    now: () => clock.time,
  });
  /** Lets ms pass and runs the next poll. */
  const poll = async (ms = POLL_MS) => {
    const { fn } = clock.timer;
    clock.timer = null;
    clock.time += ms;
    fn();
    await settle();
  };
  return { server, clock, updates, poll, shown: () => view(updates) };
}

const buttons = (v) => ['check', 'install', 'reload'].filter((b) => v[b]);

test('nothing is shown before the first answer', () => {
  const { shown } = setup(answer());
  assert.equal(shown(), null);
});

test('the version and the check button, with no polling', async () => {
  const s = setup(answer());
  await s.updates.refresh();
  assert.equal(s.shown().line, 'Server v3.0.1');
  assert.equal(s.shown().message, '');
  assert.deepEqual(buttons(s.shown()), ['check']);
  assert.equal(s.shown().busy, false);
  assert.equal(s.clock.timer, null);
});

test('an older server (404) shows nothing, one without updates (503) only its version', async () => {
  const old = setup(new ServerError(404, 'Errore 404 dal server.'));
  await old.updates.refresh();
  assert.equal(old.shown(), null);

  const off = setup(new ServerError(503, 'Sul server non ci sono gli aggiornamenti automatici.'));
  await off.updates.refresh();
  assert.equal(off.shown().line, 'Server v3.0.1');
  assert.deepEqual(buttons(off.shown()), []);

  off.server.ping = down;
  off.updates.version = '';
  await off.updates.refresh();
  assert.equal(off.shown(), null, 'no version to show');
});

test('any other error leaves things as they are', async () => {
  const s = setup(answer(), down);
  await s.updates.refresh();
  await s.updates.refresh();
  assert.equal(s.shown().line, 'Server v3.0.1');
});

test('a check waits for a state newer than the one before the request', async () => {
  const before = state('current', 1000);
  const s = setup(answer(before), answer(before), answer(before), answer(state('checking', 2000)));
  await s.updates.refresh();
  await s.updates.ask('check');
  assert.deepEqual(s.server.posts, ['check']);
  assert.equal(s.shown().message, 'Controllo in corso…');
  assert.equal(s.shown().busy, true);
  assert.equal(s.shown().check, true);
  await s.poll();
  assert.equal(s.shown().message, 'Controllo in corso…', 'the old state does not end the wait');
  await s.poll();
  s.server.replies = [answer(state('current', 3000))];
  await s.poll();
  assert.equal(s.shown().message, 'Il server è già aggiornato.');
  assert.equal(s.shown().busy, false);
  assert.equal(s.clock.timer, null, 'no polling when done');
});

test('a second press while busy does nothing', async () => {
  const s = setup(answer());
  await s.updates.refresh();
  const first = s.updates.ask('check');
  await s.updates.ask('check');
  await first;
  assert.deepEqual(s.server.posts, ['check']);
});

test('a new version is announced and installed only on confirmation', async () => {
  const s = setup(answer(), answer(), answer(state('available', 5)));
  await s.updates.refresh();
  await s.updates.ask('check');
  await s.poll();
  assert.equal(s.shown().message, 'Disponibile la v3.0.2.');
  assert.equal(s.shown().warning, 'Il server si ferma per qualche secondo.');
  assert.deepEqual(buttons(s.shown()), ['install']);
  assert.deepEqual(s.server.posts, ['check']);

  await s.updates.ask('install');
  const installing = 'Aggiornamento in corso: il server si ferma per qualche secondo.';
  assert.equal(s.shown().message, installing);
  assert.deepEqual(buttons(s.shown()), ['install']);
  assert.equal(s.shown().warning, '');
  s.server.replies = [answer(state('checking', 6))];
  await s.poll();
  assert.equal(s.shown().message, installing, 'the check before the install is part of it');
  s.server.replies = [down, new ServerError(502, 'Errore 502 dal server.'), answer(state('installing', 7))];
  await s.poll();
  await s.poll(SILENCE_MS - 1);
  assert.equal(s.shown().message, installing, 'a restarting server is not a failure');
  await s.poll();
  s.server.replies = [down];
  await s.poll(SILENCE_MS);
  assert.equal(s.shown().message, installing, 'the silence starts again after an answer');
  s.server.replies = [answer(state('updated', 8, { version: 'v3.0.2' }), 'v3.0.2')];
  await s.poll();
  assert.equal(s.shown().message, 'Server aggiornato alla v3.0.2.');
  assert.equal(s.shown().line, 'Server v3.0.2');
  assert.deepEqual(buttons(s.shown()), ['reload']);
});

test('a server silent for two minutes is reported, and found again later', async () => {
  const s = setup(answer(), answer(), down);
  await s.updates.refresh();
  await s.updates.ask('install');
  await s.poll();
  await s.poll(SILENCE_MS);
  assert.equal(s.shown().message, 'Il server non risponde.');
  assert.deepEqual(buttons(s.shown()), ['check']);
  assert.equal(s.clock.timer, null);
  s.server.replies = [answer(state('updated', 9), 'v3.0.2')];
  await s.updates.refresh();
  assert.equal(s.shown().message, 'Server aggiornato alla v3.0.2.');
  assert.deepEqual(buttons(s.shown()), ['reload']);
});

test('a failed update shows the reason and the check button again', async () => {
  const error = 'La v3.0.2 non è partita: è tornata la v3.0.1.';
  const s = setup(answer(), answer(), answer(state('failed', 5, { error })));
  await s.updates.refresh();
  await s.updates.ask('install');
  await s.poll();
  assert.equal(s.shown().message, error);
  assert.deepEqual(buttons(s.shown()), ['check']);

  s.server.replies = [answer(), answer(state('failed', 6))];
  await s.updates.ask('check');
  await s.poll();
  assert.equal(s.shown().message, 'Aggiornamento non riuscito.');
});

test('the errors of a request are shown', async () => {
  const s = setup(answer());
  await s.updates.refresh();
  s.server.post = new ServerError(429, 'Controllo appena chiesto: riprova tra un minuto.');
  await s.updates.ask('check');
  assert.equal(s.shown().message, 'Controllo appena chiesto: riprova tra un minuto.');
  assert.deepEqual(buttons(s.shown()), ['check']);
  assert.equal(s.clock.timer, null);

  s.server.replies = [down];
  await s.updates.ask('check');
  assert.equal(s.shown().message, 'Server non raggiungibile.');
  assert.deepEqual(s.server.posts, ['check'], 'nothing asked without the state before');
});

test('a request refused because there are no updates (503) takes the button away', async () => {
  const s = setup(answer());
  await s.updates.refresh();
  s.server.post = new ServerError(503, 'Sul server non ci sono gli aggiornamenti automatici.');
  await s.updates.ask('check');
  assert.equal(s.shown().message, 'Sul server non ci sono gli aggiornamenti automatici.');
  assert.deepEqual(buttons(s.shown()), []);
});

test('if another update is running (409), its state is shown', async () => {
  const s = setup(answer(), answer(), answer(state('installing', 5)), answer(state('current', 6)));
  await s.updates.refresh();
  s.server.post = new ServerError(409, 'Un aggiornamento è già in corso.');
  await s.updates.ask('check');
  await s.poll();
  assert.match(s.shown().message, /^Aggiornamento in corso/);
  await s.poll();
  assert.equal(s.shown().message, 'Il server è già aggiornato.');
});

test('an error that is not a restart ends the wait', async () => {
  const s = setup(answer(), answer(), new ServerError(401, 'Codice di accesso sbagliato.'));
  await s.updates.refresh();
  await s.updates.ask('check');
  await s.poll();
  assert.equal(s.shown().message, 'Codice di accesso sbagliato.');
  assert.equal(s.clock.timer, null);

  s.server.replies = [answer(), new ServerError(404, 'Errore 404 dal server.')];
  await s.updates.ask('check');
  await s.poll();
  assert.equal(s.shown(), null);
});

for (const [what, action, newer, ms, message] of [
  ['a check that never starts', 'check', null, CHECK_LIMIT_MS, 'Il controllo non è partito: riprova.'],
  ['a check that never ends', 'check', 'checking', CHECK_LIMIT_MS, 'Il controllo non è finito: riprova.'],
  ['an install that never starts', 'install', null, CHECK_LIMIT_MS, 'L’aggiornamento non è partito: riprova.'],
  [
    'an install that never ends',
    'install',
    'installing',
    INSTALL_LIMIT_MS,
    'L’aggiornamento non è finito: ricontrolla.',
  ],
]) {
  test(`${what} has a time limit`, async () => {
    const s = setup(answer());
    await s.updates.refresh();
    await s.updates.ask(action);
    if (newer) s.server.replies = [answer(state(newer, 5))];
    await s.poll(ms - 1);
    assert.equal(s.shown().busy, true);
    await s.poll(1);
    assert.equal(s.shown().message, message);
    assert.equal(s.clock.timer, null);
  });
}

test('on connecting, a new version found by others is shown', async () => {
  const s = setup(answer(state('available', 5)), answer(state('current', 6)));
  await s.updates.refresh();
  assert.equal(s.shown().message, 'Disponibile la v3.0.2.');
  await s.updates.refresh();
  assert.equal(s.shown().message, '', 'no longer there');
});

test('on connecting, old results and versions already installed are not shown', async () => {
  for (const old of [state('updated', 5), state('failed', 5), state('current', 5)]) {
    const s = setup(answer(old));
    await s.updates.refresh();
    assert.equal(s.shown().message, '');
    assert.deepEqual(buttons(s.shown()), ['check']);
  }
  const done = setup(answer(state('available', 5), 'v3.0.2'));
  await done.updates.refresh();
  assert.equal(done.shown().message, '');
});

test('on connecting, an update in progress is followed to its end', async () => {
  const s = setup(
    answer(state('installing', 5)),
    answer(state('installing', 5)),
    answer(state('updated', 6, { version: 'v3.0.2' }), 'v3.0.2'),
  );
  await s.updates.refresh();
  assert.match(s.shown().message, /^Aggiornamento in corso/);
  await s.updates.refresh();
  await s.poll();
  await s.poll();
  assert.equal(s.shown().message, 'Server aggiornato alla v3.0.2.');

  const check = setup(answer(state('checking', 5)), answer(state('available', 6)));
  await check.updates.refresh();
  assert.equal(check.shown().message, 'Controllo in corso…');
  await check.poll();
  assert.equal(check.shown().message, 'Disponibile la v3.0.2.');
});

test('a server found with another version asks to reload', async () => {
  const s = setup(answer(), answer(null, 'v3.0.2'));
  await s.updates.refresh();
  await s.updates.refresh();
  assert.equal(s.shown().message, 'Server aggiornato alla v3.0.2.');
  assert.deepEqual(buttons(s.shown()), ['reload']);
  await s.updates.refresh();
  assert.deepEqual(buttons(s.shown()), ['reload'], 'until the page is loaded again');
});

test('a note replaces the message until the next change', async () => {
  const s = setup(answer(state('updated', 5)), answer(null, 'v3.0.2'));
  await s.updates.refresh();
  await s.updates.refresh();
  s.updates.hold('Modifiche ancora in invio.');
  assert.equal(s.shown().message, 'Modifiche ancora in invio.');
});

test('stopping ends the polling and ignores the answers still coming', async () => {
  const s = setup(answer());
  await s.updates.refresh();
  await s.updates.ask('check');
  s.updates.stop();
  assert.equal(s.clock.timer, null);
  const changes = s.clock.changes;
  await s.updates.refresh();
  await s.updates.ask('check');
  assert.equal(s.clock.changes, changes);

  const early = setup(answer(), answer(state('available', 5)));
  const pending = early.updates.refresh();
  early.updates.stop();
  await pending;
  assert.equal(early.shown(), null);

  const late = setup(answer());
  await late.updates.refresh();
  const asking = late.updates.ask('check');
  late.updates.stop();
  await asking;
  assert.equal(late.clock.timer, null);
});

test('a read started before a request does not overwrite it', async () => {
  const s = setup(answer(), answer(state('available', 5)), answer());
  await s.updates.refresh();
  const reading = s.updates.refresh();
  const asking = s.updates.ask('check');
  await Promise.all([reading, asking]);
  assert.equal(s.shown().message, 'Controllo in corso…');
});

test('the default timer polls by itself', async () => {
  let reads = 0;
  const api = { update: async () => (reads++, answer(state('checking', 5))) };
  const updates = new Updates({ api, onChange: () => {} });
  await updates.refresh();
  await new Promise((r) => setTimeout(r, POLL_MS + 200));
  updates.stop();
  assert.equal(reads, 2);
});
