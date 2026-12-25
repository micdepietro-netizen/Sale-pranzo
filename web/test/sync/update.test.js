import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ServerError } from '../../src/sync/api.js';
import {
  CHECK_EVERY_S,
  CHECK_LIMIT_MS,
  INSTALL_LIMIT_MS,
  POLL_MS,
  SILENCE_MS,
  Updates,
  view,
} from '../../src/sync/update.js';

const answer = (status = null, version = 'v3.0.1') => ({ version, status });
const state = (name, at, extra = {}) => ({ state: name, at, version: 'v3.0.1', latest: 'v3.0.2', error: '', ...extra });
const down = new ServerError(0, 'Server non raggiungibile.');
const settle = () => new Promise((r) => setImmediate(r));

/**
 * A server that gives the queued answers (the last one forever) and a clock
 * moved by hand, with one timer for the reads and one for the count.
 */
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
  const clock = { time: 0, timer: null, tick: null, changes: 0, ticks: 0 };
  const results = [];
  const updates = new Updates({
    api,
    onChange: () => clock.changes++,
    onTick: () => clock.ticks++,
    onResult: (r) => results.push(`${r.kind} ${r.version}`.trim()),
    later: (fn, ms) => (clock[ms > 1000 ? 'timer' : 'tick'] = { fn, ms }),
    cancel: (t) => {
      for (const k of ['timer', 'tick']) if (t && clock[k] === t) clock[k] = null;
    },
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
  /** Lets ms pass and runs the timer of the count, late or not. */
  const tick = (ms = clock.tick.ms) => {
    const { fn } = clock.tick;
    clock.tick = null;
    clock.time += ms;
    fn();
  };
  const shown = () => view(updates);
  /** The words of the button; in brackets when it cannot be pressed. */
  const button = () => {
    const b = shown().button;
    return b && (b.press ? b.label : `(${b.label})`);
  };
  return { server, clock, results, updates, poll, tick, shown, button };
}

const CHECK = 'Controlla aggiornamenti';
const INSTALLING = '(Aggiornamento…)';
const tooSoon = (retryAfter) => Object.assign(new ServerError(429, 'Troppo presto.'), { retryAfter });

/** Connected, and the check asked and taken. */
async function checking(...replies) {
  const s = setup(...replies);
  await s.updates.refresh();
  await s.updates.ask('check');
  return s;
}

test('nothing is shown before the first answer', () => {
  const { shown } = setup(answer());
  assert.equal(shown(), null);
});

test('the version and the check button, with no polling', async () => {
  const s = setup(answer());
  await s.updates.refresh();
  assert.equal(s.shown().line, 'Server v3.0.1');
  assert.equal(s.button(), CHECK);
  assert.equal(s.clock.timer, null);
  assert.equal(s.clock.tick, null);
});

test('an older server (404) shows nothing, one without updates (503) only its version', async () => {
  const old = setup(new ServerError(404, 'Errore 404 dal server.'));
  await old.updates.refresh();
  assert.equal(old.shown(), null);

  const off = setup(new ServerError(503, 'Sul server non ci sono gli aggiornamenti automatici.'));
  await off.updates.refresh();
  assert.deepEqual(off.shown(), { line: 'Server v3.0.1', button: null });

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
  const s = await checking(answer(before), answer(before), answer(before), answer(state('checking', 2000)));
  assert.deepEqual(s.server.posts, ['check']);
  assert.equal(s.button(), '(Attendi 60)');
  await s.poll();
  assert.deepEqual(s.results, [], 'the old state does not end the wait');
  await s.poll();
  s.server.replies = [answer(state('current', 3000))];
  await s.poll();
  assert.deepEqual(s.results, ['current v3.0.2']);
  assert.equal(s.button(), '(Attendi 54)', 'the count goes on after the result');
  assert.equal(s.clock.timer, null, 'no polling when done');
});

test('the count follows the clock, one number a second, and ends on the check button', async () => {
  const s = await checking(answer(), answer(), answer(state('current', 5)));
  await s.poll();
  s.tick();
  assert.equal(s.button(), '(Attendi 57)');
  assert.equal(s.clock.ticks, 1);
  s.tick(400);
  assert.equal(s.clock.tick.ms, 600, 'to the next number');
  s.tick(30000);
  assert.equal(s.button(), '(Attendi 27)', 'a device that slept');
  s.tick(27000);
  assert.equal(s.button(), CHECK);
  assert.equal(s.clock.tick, null);
});

test('a check longer than the count says only to wait', async () => {
  const s = await checking(answer());
  s.tick(CHECK_EVERY_S * 1000);
  assert.equal(s.button(), '(Attendi)');
});

test('the count starts from when the server took the request', async () => {
  const s = setup(answer());
  await s.updates.refresh();
  const asking = s.updates.ask('check');
  assert.equal(s.button(), '(Attendi 60)', 'at once');
  s.clock.time = 5000;
  await asking;
  assert.equal(s.button(), '(Attendi 60)');
});

test('asked too soon: no result, only the seconds the server says', async () => {
  for (const [said, wait] of [
    [23, '(Attendi 23)'],
    [undefined, '(Attendi 60)'],
  ]) {
    const s = setup(answer());
    await s.updates.refresh();
    s.server.post = tooSoon(said);
    await s.updates.ask('check');
    assert.equal(s.button(), wait);
    assert.deepEqual(s.results, []);
    assert.equal(s.clock.timer, null);
  }
});

test('a second press while busy does nothing', async () => {
  const s = setup(answer());
  await s.updates.refresh();
  const first = s.updates.ask('check');
  await s.updates.ask('check');
  await first;
  assert.deepEqual(s.server.posts, ['check']);
});

test('a new version is announced, and on the button once the popup is answered', async () => {
  const s = await checking(answer(), answer(), answer(state('available', 5)));
  await s.poll();
  assert.deepEqual(s.results, ['available v3.0.2']);
  assert.equal(s.button(), '(Attendi 58)', 'behind the popup');
  s.updates.answered();
  assert.equal(s.button(), 'Aggiorna');
  assert.deepEqual(s.server.posts, ['check']);

  await s.updates.ask('install');
  assert.equal(s.button(), INSTALLING);
  s.server.replies = [answer(state('checking', 6))];
  await s.poll();
  assert.equal(s.button(), INSTALLING, 'the check before the install is part of it');
  s.server.replies = [down, new ServerError(502, 'Errore 502 dal server.'), answer(state('installing', 7))];
  await s.poll();
  await s.poll(SILENCE_MS - 1);
  assert.equal(s.button(), INSTALLING, 'a restarting server is not a failure');
  await s.poll();
  s.server.replies = [down];
  await s.poll(SILENCE_MS);
  assert.equal(s.button(), INSTALLING, 'the silence starts again after an answer');
  s.server.replies = [answer(state('updated', 8, { version: 'v3.0.2' }), 'v3.0.2')];
  await s.poll();
  assert.equal(s.shown().line, 'Server v3.0.2');
  assert.equal(s.button(), 'Ricarica');
  assert.deepEqual(s.results, ['available v3.0.2', 'updated v3.0.2']);
});

test('a popup still open when the count ends leaves the new version on the button', async () => {
  const s = await checking(answer(), answer(), answer(state('available', 5)));
  await s.poll();
  s.tick(CHECK_EVERY_S * 1000);
  assert.equal(s.button(), 'Aggiorna');
});

test('a server silent for two minutes fails the install, and is found again later', async () => {
  const s = setup(answer(), answer(), down);
  await s.updates.refresh();
  await s.updates.ask('install');
  await s.poll();
  await s.poll(SILENCE_MS);
  assert.deepEqual(s.results, ['installFailed']);
  assert.equal(s.button(), CHECK);
  assert.equal(s.clock.timer, null);
  s.server.replies = [answer(state('updated', 9), 'v3.0.2')];
  await s.updates.refresh();
  assert.equal(s.button(), 'Ricarica');
  assert.deepEqual(s.results, ['installFailed'], 'found again without a popup');
});

test('a failed check or install is announced, whatever the reason', async () => {
  const error = 'La v3.0.2 non è partita: è tornata la v3.0.1.';
  const s = setup(answer(), answer(), answer(state('failed', 5, { error })));
  await s.updates.refresh();
  await s.updates.ask('install');
  await s.poll();
  assert.deepEqual(s.results, ['installFailed']);
  assert.equal(s.button(), CHECK);

  s.server.replies = [answer(), answer(state('failed', 6))];
  await s.updates.ask('check');
  await s.poll();
  assert.deepEqual(s.results, ['installFailed', 'checkFailed']);
  assert.equal(s.button(), '(Attendi 58)', 'the server took it: it still counts');
});

test('a check the server did not take is announced, with nothing to wait', async () => {
  const s = setup(answer());
  await s.updates.refresh();
  s.server.post = new ServerError(500, 'Non riesco a chiedere l’aggiornamento.');
  await s.updates.ask('check');
  assert.equal(s.button(), CHECK);
  assert.equal(s.clock.timer, null);
  assert.equal(s.clock.tick, null);

  s.server.replies = [down];
  await s.updates.ask('check');
  assert.equal(s.button(), CHECK);
  assert.deepEqual(s.results, ['checkFailed', 'checkFailed']);
  assert.deepEqual(s.server.posts, ['check'], 'nothing asked without the state before');
});

test('a request refused because there are no updates (503) takes the button away', async () => {
  const s = setup(answer());
  await s.updates.refresh();
  s.server.post = new ServerError(503, 'Sul server non ci sono gli aggiornamenti automatici.');
  await s.updates.ask('check');
  assert.equal(s.button(), null);
  assert.deepEqual(s.results, ['checkFailed']);
});

test('if another update is running (409), it is followed and its end announced', async () => {
  const s = setup(answer(), answer(), answer(state('installing', 5)), answer(state('current', 6)));
  await s.updates.refresh();
  s.server.post = new ServerError(409, 'Un aggiornamento è già in corso.');
  await s.updates.ask('check');
  assert.equal(s.button(), '(Attendi)', 'not taken: nothing to count');
  await s.poll();
  assert.equal(s.button(), INSTALLING);
  await s.poll();
  assert.equal(s.button(), CHECK);
  assert.deepEqual(s.results, ['current v3.0.2']);
});

test('an update of others that ends a check asked here has no popup', async () => {
  const s = await checking(answer(), answer(), answer(state('updated', 5, { version: 'v3.0.2' }), 'v3.0.2'));
  await s.poll();
  assert.equal(s.button(), 'Ricarica');
  assert.deepEqual(s.results, []);
});

test('an error that is not a restart ends the wait', async () => {
  const s = await checking(answer(), answer(), new ServerError(401, 'Codice di accesso sbagliato.'));
  await s.poll();
  assert.deepEqual(s.results, ['checkFailed']);
  assert.equal(s.clock.timer, null);

  s.server.replies = [answer(), new ServerError(404, 'Errore 404 dal server.')];
  await s.updates.ask('check');
  await s.poll();
  assert.equal(s.shown(), null);
  assert.deepEqual(s.results, ['checkFailed', 'checkFailed']);
});

for (const [what, action, newer, ms] of [
  ['a check that never starts', 'check', null, CHECK_LIMIT_MS],
  ['a check that never ends', 'check', 'checking', CHECK_LIMIT_MS],
  ['an install that never starts', 'install', null, CHECK_LIMIT_MS],
  ['an install that never ends', 'install', 'installing', INSTALL_LIMIT_MS],
]) {
  test(`${what} has a time limit`, async () => {
    const s = setup(answer());
    await s.updates.refresh();
    await s.updates.ask(action);
    if (newer) s.server.replies = [answer(state(newer, 5))];
    await s.poll(ms - 1);
    assert.deepEqual(s.results, []);
    await s.poll(1);
    assert.deepEqual(s.results, [`${action}Failed`]);
    assert.equal(s.clock.timer, null);
  });
}

test('on connecting, a new version found by others is on the button, without a popup', async () => {
  const s = setup(answer(state('available', 5)), answer(state('current', 6)));
  await s.updates.refresh();
  assert.equal(s.button(), 'Aggiorna');
  await s.updates.refresh();
  assert.equal(s.button(), CHECK, 'no longer there');
  assert.deepEqual(s.results, []);
});

test('on connecting, old results and versions already installed are not shown', async () => {
  for (const old of [state('updated', 5), state('failed', 5), state('current', 5)]) {
    const s = setup(answer(old));
    await s.updates.refresh();
    assert.equal(s.button(), CHECK);
    assert.deepEqual(s.results, []);
  }
  const done = setup(answer(state('available', 5), 'v3.0.2'));
  await done.updates.refresh();
  assert.equal(done.button(), CHECK);
});

test('on connecting, an update in progress is followed to its end, without a popup', async () => {
  const s = setup(
    answer(state('installing', 5)),
    answer(state('installing', 5)),
    answer(state('updated', 6, { version: 'v3.0.2' }), 'v3.0.2'),
  );
  await s.updates.refresh();
  assert.equal(s.button(), INSTALLING);
  await s.updates.refresh();
  await s.poll();
  await s.poll();
  assert.equal(s.button(), 'Ricarica');
  assert.deepEqual(s.results, []);

  const check = setup(answer(state('checking', 5)), answer(state('available', 6)));
  await check.updates.refresh();
  assert.equal(check.button(), '(Attendi)');
  await check.poll();
  assert.equal(check.button(), 'Aggiorna');
  assert.deepEqual(check.results, []);
});

test('a server found with another version asks to reload', async () => {
  const s = setup(answer(), answer(null, 'v3.0.2'));
  await s.updates.refresh();
  await s.updates.refresh();
  assert.equal(s.button(), 'Ricarica');
  await s.updates.refresh();
  assert.equal(s.button(), 'Ricarica', 'until the page is loaded again');
});

test('stopping ends the polling and the count, and ignores the answers still coming', async () => {
  const s = await checking(answer());
  s.updates.stop();
  assert.equal(s.clock.timer, null);
  assert.equal(s.clock.tick, null);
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
  assert.equal(late.clock.tick, null);
});

test('a read started before a request does not overwrite it', async () => {
  const s = setup(answer(), answer(state('available', 5)), answer());
  await s.updates.refresh();
  const reading = s.updates.refresh();
  const asking = s.updates.ask('check');
  await Promise.all([reading, asking]);
  assert.equal(s.button(), '(Attendi 60)');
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
