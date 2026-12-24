// A model of shared editing: the real connection.js and session.js on two or
// three devices with one or two tabs, a server with the rules of server/, and a
// network that loses, delays, breaks and falls silent. After everything
// reconnects:
//   - every tab shows what the server has;
//   - no work vanished without a notice;
//   - no work done without knowing the server's state overwrote another device.
//
// SYNC_MODEL_RUNS runs (from SYNC_MODEL_SEED), 150 by default. A failing run
// prints its seed and what happened; SYNC_MODEL_SEED=n SYNC_MODEL_RUNS=1 runs
// it again. SYNC_MODEL_LOGS=folder writes the shortest run of each problem.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { EXEMPT, World } from './model/world.js';

const RUNS = Number(process.env.SYNC_MODEL_RUNS || 150);
const FIRST = Number(process.env.SYNC_MODEL_SEED || 1);
const STEPS = 45;

/** mulberry32. */
function generator(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const table = (id, x, p = null) => ({ id, x, y: 800, k: 1, h: [1, 1], p, sh: 'I', a: 0, rot: 0, mir: 0, in: 1 });
const group = (id, n) => ({ id, n, p: 4, sh: 'A' });

async function setUp(world) {
  const { random } = world;
  const screen = {
    ver: 7,
    name: 'x',
    tables: [table('a', 1), table('b', 2), table('c', 3, 7)],
    res: [group(7, 'G7'), group(8, 'G8')],
    zones: [],
    nid: 9,
  };
  const count = random() < 0.5 ? 2 : 3;
  // Each device has its own settings when it starts.
  for (let i = 0; i < count; i++) {
    const own = { p: { chair: 40 + i * 5 }, sim: i ? { stock: 20 + i, date: `2027-01-0${i}` } : {} };
    world.addDevice(['Anna', 'Bruno', 'Carla'][i], { ...screen, ...own });
  }
  const first = await world.openTab(world.devices[0], 0);
  await world.settle(3, 300);
  first.app.saveEvening('A').catch(() => {});
  await world.settle(3, 300);
  first.app.saveEvening('B').catch(() => {});
  await world.settle(2, 100);
  // Some evenings are on the server since before they had date, limits and settings.
  if (random() < 0.4) world.forgetEntries();
  first.app.openEvening('A').catch(() => {});
  await world.settle(3, 300);
  for (const device of world.devices.slice(1)) {
    const tab = await world.openTab(device, 0);
    await world.settle(3, 300);
    tab.app.openEvening('A').catch(() => {});
    await world.settle(3, 300);
  }
  if (random() < 0.5) {
    await world.openTab(world.devices[0], 1);
    await world.settle(3, 300);
  }
  for (const tab of world.allTabs()) assert.ok(tab.app.sharing(), 'every tab shares A at the start');
  assert.deepEqual(world.problems, []);
  assert.deepEqual(world.notices, [], 'opening the same evening asks nothing of anyone');
  // What set the world up is not part of the run.
  world.edits.length = 0;
}

/** The changes a person makes, on what the tab shows. */
function work(world, tab) {
  const { random } = world;
  const pick = (list) => list[Math.floor(random() * list.length)];
  const next = () => ++world.uniq;
  const of = (what, fn) => world.edit(tab, what, fn);
  const kinds = [
    [10, () => of('move', (S) => S.tables.length > 0 && (pick(S.tables).x = next()))],
    [5, () => of('rotate', (S) => S.tables.length > 0 && (pick(S.tables).rot = next()))],
    [
      4,
      () =>
        of('seat', (S) => {
          if (!S.tables.length || !S.res.length) return false;
          Object.assign(pick(S.tables), { p: pick(S.res).id, pp: next() });
        }),
    ],
    [
      1,
      () =>
        of('unseat', (S) => {
          const seated = S.tables.filter((t) => t.p != null);
          if (!seated.length) return false;
          const t = pick(seated);
          t.p = null;
          delete t.pp;
        }),
    ],
    [2, () => of('delete table', (S) => S.tables.length > 0 && S.tables.splice(S.tables.indexOf(pick(S.tables)), 1))],
    [
      1,
      () =>
        of('add table', (S, app) => {
          if (S.tables.length > 5) return false;
          S.tables.push({ ...table(app.newTableId(), next()) });
        }),
    ],
    [3, () => of('rename group', (S) => S.res.length > 0 && (pick(S.res).n = `G${next()}`))],
    [2, () => of('resize group', (S) => S.res.length > 0 && (pick(S.res).p = next()))],
    [
      1,
      () =>
        of('add group', (S, app) => {
          if (S.res.length > 4) return false;
          const id = app.newReservationId();
          S.res.push(group(id, `G${next()}`));
        }),
    ],
    [
      3,
      () =>
        of('delete group', (S) => {
          if (!S.res.length) return false;
          const r = pick(S.res);
          S.res.splice(S.res.indexOf(r), 1);
          for (const t of S.tables) {
            if (t.p !== r.id) continue;
            t.p = null;
            delete t.pp;
          }
        }),
    ],
    [
      1,
      () =>
        of('reorder', (S) => {
          if (S.res.length < 2) return false;
          S.res.push(S.res.shift());
        }),
    ],
    [1, () => of('add zone', (S) => void (S.zones = [...S.zones, [next(), 0, 10, 10]]))],
    [1, () => of('remove zone', (S) => S.zones.length > 0 && void S.zones.splice(0, 1))],
    [6, () => setting(world, of, pick)],
    [
      2,
      () =>
        of('times of a table', (S) => {
          if (!S.tables.length) return false;
          const t = pick(S.tables);
          // A move carried out is of the time it was made for.
          delete t.done;
          if (t.s !== undefined && random() < 0.3) {
            delete t.s;
            delete t.e;
          } else {
            t.s = next() % 1400;
            t.e = t.s + 1 + (next() % 1400);
          }
        }),
    ],
    [
      2,
      () =>
        of('done', (S) => {
          const timed = S.tables.filter((t) => t.s !== undefined);
          if (!timed.length) return false;
          const t = pick(timed);
          if (t.done) delete t.done;
          else t.done = true;
        }),
    ],
    // Never a departure before the arrival: that one counts as missing.
    [2, () => of('arrival', (S) => S.res.length > 0 && void (pick(S.res).arr = next() % 1400))],
    [1, () => of('departure', (S) => S.res.length > 0 && void (pick(S.res).left = 1400 + (next() % 1400)))],
    [
      2,
      () => {
        const key = pick(['doors', 'party', 'merge']);
        of(`toggle ${key}`, (S) => void (S.p[key] = !S.p[key]));
      },
    ],
  ];
  return weighted(random, kinds)();
}

function weighted(random, kinds) {
  let left = random() * kinds.reduce((n, [w]) => n + w, 0);
  return kinds.find(([w]) => (left -= w) < 0)[1];
}

const ORDERS = ['QRS', 'QSR', 'RQS', 'RSQ', 'SQR', 'SRQ'];

/** A change of the date, of a limit or of a setting of the layout. */
function setting(world, of, pick) {
  const next = () => ++world.uniq;
  const day = () => new Date(Date.UTC(2027, 0, 1) + next() * 86_400_000).toISOString().slice(0, 10);
  const changes = {
    date: (S) => void (world.random() < 0.2 ? delete S.sim.date : (S.sim.date = day())),
    // Never removed: the page always needs it.
    stock: (S) => void (S.sim.stock = next() % 999),
    maxMoves: (S) => void (S.sim.maxMoves = next() % 99),
    chair: (S) => void (S.p.chair = next() % 500),
    seat: (S) => void (S.p.seat = next() % 500),
    comfort: (S) => void (S.p.comfort = S.p.comfort === 'comodo' ? 'compatto' : 'comodo'),
    rows: (S) => void (S.p.rows = !S.p.rows),
    order: (S) => void (S.sim.order = pick(ORDERS.filter((o) => o !== S.sim.order))),
    reset: (S) => void (S.sim.reset = next() % 240),
    open: (S) => void (S.sim.open = `${String(next() % 24).padStart(2, '0')}:${String(next() % 60).padStart(2, '0')}`),
  };
  const key = pick(Object.keys(changes));
  of(`set ${key}`, changes[key]);
}

/** Opening, saving and deleting evenings. */
function evening(world, tab) {
  const { random } = world;
  const { app } = tab;
  if (!app.live.api || !app.live.session) return;
  const quiet = () => {};
  const act = (what, fn) => {
    world.note(`${world.label(tab)} ${what}`);
    app.ctx.sel = -1;
    fn().catch(quiet);
  };
  const r = random();
  const name = random() < 0.65 ? 'A' : 'B';
  const open = app.sharing() ? app.live.session.name : null;
  if (r < 0.55) {
    // The opening takes the screen: what follows is no longer for a saving.
    act(`opens evening ${name}`, () => app.openEvening(name).then(() => tab.saving && (tab.saving.open = false)));
  } else if (r < 0.75 && open && app.ctx.S.name === open) act(`saves ${open} again`, () => app.saveEvening(open));
  else if (r < 0.88) act('deletes evening B', () => app.deleteEvening('B'));
  else if (!world.server.serate.has('B')) {
    world.note(`${world.label(tab)} saves evening B`);
    app.ctx.sel = -1;
    world.save(tab, 'B');
  }
}

async function run(seed) {
  const random = generator(seed);
  const world = new World(random);
  const pick = (list) => list[Math.floor(random() * list.length)];
  try {
    await setUp(world);
    // Each run leans on some troubles more than on others.
    const lean = () => random() * random() * 3;
    const bias = { net: lean(), server: lean(), channel: lean(), dead: lean(), tabs: lean(), evening: lean() };
    for (world.step = 1; world.step <= STEPS; world.step++) {
      const tabs = world.allTabs();
      const tab = tabs.length ? pick(tabs) : null;
      const device = pick(world.devices);
      const kinds = [
        [30, () => tab && work(world, tab)],
        [22, () => tab && world.deliver(tab, 1 + Math.floor(random() * 3))],
        [22, () => tab?.held.length && world.answer(tab, random() < 0.8 ? 0 : tab.held.length - 1)],
        [6, () => world.advance(Math.floor(random() * 35000))],
        [3 * bias.net, () => world.setOnline(device, !device.online)],
        [10 * bias.net, () => tab && (tab.fault = pick(['request', 'answer', 'hang', 'late', 'error', 'errorAfter']))],
        [5 * bias.net, () => world.land(Math.floor(random() * 3))],
        [2 * bias.channel, () => tab && world.dropMessage(tab)],
        [1 * bias.channel, () => tab && world.swapMessages(tab)],
        [1 * bias.dead, () => tab && (tab.mute = true)],
        [2 * bias.server, () => world.serverUp && world.crash()],
        [3 * bias.server, () => world.setServer(!world.serverUp)],
        [4 * bias.channel, () => tab && (tab.chan === 'down' ? world.restoreChannel(tab) : world.breakChannel(tab))],
        [3 * bias.dead, () => tab && world.killChannel(tab)],
        [1, () => tab && world.signal(tab, random() < 0.5 ? 'online' : 'visibilitychange')],
        [3 * bias.tabs, () => tab && world.closeTab(tab)],
        [
          4 * bias.tabs,
          async () => {
            const slot = device.tabs.indexOf(null);
            if (slot >= 0) await world.openTab(device, slot);
          },
        ],
        [4 * bias.evening, () => tab && evening(world, tab)],
      ];
      await weighted(random, kinds)();
      await world.advance(Math.floor(random() * 400));
    }
    const problems = await world.finish();
    return { seed, problems, log: world.log, exempt: world.exempt };
  } catch (e) {
    return { seed, problems: [`threw: ${e.stack}`], log: world.log, exempt: world.exempt };
  } finally {
    world.close();
  }
}

/** Two devices sharing evening A, set up by hand. */
async function pair() {
  const world = new World(generator(1));
  const screen = {
    ver: 7,
    name: 'x',
    tables: [table('a', 1), table('b', 2)],
    res: [group(7, 'G7')],
    zones: [],
    nid: 9,
  };
  const anna = world.addDevice('Anna', screen);
  const bruno = world.addDevice('Bruno', screen);
  const a = await world.openTab(anna, 0);
  await world.settle(3, 300);
  a.app.saveEvening('A').catch(() => {});
  await world.settle(3, 300);
  const b = await world.openTab(bruno, 0);
  await world.settle(3, 300);
  b.app.openEvening('A').catch(() => {});
  await world.settle(3, 300);
  assert.ok(a.app.sharing() && b.app.sharing(), 'both share A');
  world.edits.length = 0;
  world.step = 1;
  return { world, anna, a, b };
}

const move = (world, tab, id, x) =>
  world.edit(tab, `move ${id}`, (S) => void (S.tables.find((t) => t.id === id).x = x));
const rotate = (world, tab, id, rot) =>
  world.edit(tab, `rotate ${id}`, (S) => void (S.tables.find((t) => t.id === id).rot = rot));
const serata = (world) => world.server.serate.get('A').doc;

/**
 * a chooses a number of tables and b does something else while the server does
 * not answer: the number is there afterwards, or a says it could not send it.
 */
async function chosenApart(world, a, b, old, other) {
  if (old) {
    world.forgetEntries();
    for (const tab of [a, b]) tab.app.openEvening('A').catch(() => {});
    await world.settle(3, 300);
  }
  for (let order = 0; order < 2; order++) {
    world.step++;
    const chosen = 129 + order;
    await world.setServer(false);
    await world.advance(200);
    world.edit(a, 'stock', (S) => void (S.sim.stock = chosen));
    other();
    // The other one first, then the other way round.
    await world.advance(1000 + order * 2000);
    await world.setServer(true);
    for (const tab of [a, b]) if (tab.chan === 'down') world.restoreChannel(tab);
    await world.settle(20, 1000);
    const said = world.notices.some((n) => n.device === a.device.name && /assetto/.test(n.text));
    assert.ok(serata(world).m.stock === chosen || said, `lost ${chosen}: ${serata(world).m.stock}`);
  }
}

/** The cases found in review, each replayed and then checked like a run. */
const CASES = {
  async 'the channel is down but requests pass'({ world, a, b }) {
    world.breakChannel(a);
    move(world, a, 'b', 50);
    await world.settle(2, 300);
    world.step++;
    move(world, b, 'a', 100);
    await world.settle(2, 300);
    world.step++;
    move(world, a, 'a', 200);
    await world.settle(2, 300);
    assert.equal(serata(world).t.a.x, 100);
  },
  async 'a second tab opened while the server is down'({ world, anna }) {
    await world.setServer(false);
    const second = await world.openTab(anna, 1);
    await world.advance(1000);
    move(world, second, 'a', 100);
    await world.setServer(true);
    await world.settle(20, 5000);
    assert.equal(serata(world).t.a.x, 100);
  },
  async 'two tabs offline change the same table and close'({ world, anna, a }) {
    const second = await world.openTab(anna, 1);
    await world.settle(3, 300);
    await world.setOnline(anna, false);
    move(world, a, 'a', 100);
    rotate(world, second, 'a', 90);
    world.edit(a, 'doors', (S) => void (S.p.doors = !S.p.doors));
    world.edit(second, 'party', (S) => void (S.p.party = !S.p.party));
    const doors = serata(world).m.doors;
    await world.advance(1000);
    world.closeTab(a);
    world.closeTab(second);
    await world.setOnline(anna, true);
    await world.openTab(anna, 0);
    await world.settle(20, 5000);
    assert.deepEqual([serata(world).t.a.x, serata(world).t.a.rot], [100, 90]);
    assert.equal(serata(world).m.doors, !doors);
  },
  async 'two devices on an evening saved before it had date, limits and settings'({ world, anna, a, b }) {
    const bruno = b.device;
    world.closeTab(a);
    world.closeTab(b);
    world.forgetEntries();
    // Bruno's device has settings and a limit of its own.
    const screen = JSON.parse(bruno.storage.get('simSale2'));
    screen.p.chair = 50;
    screen.sim.stock = 30;
    bruno.storage.set('simSale2', JSON.stringify(screen));
    const tabs = [await world.openTab(anna, 0), await world.openTab(bruno, 0)];
    await world.settle(10, 1000);
    assert.ok(tabs.every((tab) => tab.app.sharing()));
    assert.equal(serata(world).m.chair, undefined, 'reading it writes nothing');
    world.step++;
    // Both change something before hearing of the other.
    move(world, tabs[0], 'a', 100);
    move(world, tabs[1], 'b', 200);
    await world.settle(10, 1000);
    for (const tab of tabs) {
      const { p, sim } = tab.app.ctx.S;
      // Only one that no device filled in yet stays as each has it.
      assert.equal(p.chair, serata(world).m.chair);
      assert.equal(sim.stock, serata(world).m.stock ?? (tab.device === bruno ? 30 : undefined));
    }
    assert.deepEqual(world.notices, []);
  },
  // The two ways a chosen setting was lost without a word with all of them
  // travelling together: chosen while the server does not answer, while another
  // device moves a table, or changes another setting.
  async 'a setting chosen offline on an old evening, a table moved elsewhere'({ world, a, b }) {
    await chosenApart(world, a, b, true, () => move(world, b, 'b', 200));
  },
  async 'a setting chosen offline, another setting changed elsewhere'({ world, a, b }) {
    await chosenApart(world, a, b, false, () => world.edit(b, 'chair', (S) => void (S.p.chair = 77)));
  },
  async 'a write that fails on the server, sent again after the others had it'({ world, a, b }) {
    a.fault = 'errorAfter';
    move(world, a, 'a', 100);
    await world.advance(10);
    // The others have it at once; the one who made it is told to send it again.
    world.deliver(b, 1000);
    while (a.held.length) world.answer(a);
    await world.advance(10);
    world.step++;
    move(world, b, 'b', 200);
    await world.settle(10, 1000);
    assert.deepEqual([serata(world).t.a.x, serata(world).t.b.x], [100, 200]);
    assert.deepEqual(world.notices, []);
  },
  async 'another tab opens again the evening of the plan on this one'({ world, anna, a }) {
    a.app.saveEvening('B').catch(() => {});
    // The answer is still on its way when the second tab starts.
    await world.advance(10);
    const second = await world.openTab(anna, 1);
    await world.settle(0, 0);
    a.app.openEvening('A').catch(() => {});
    await world.settle(3, 300);
    world.step++;
    move(world, second, 'a', 100);
    await world.settle(10, 1000);
    assert.equal(serata(world).t.a.x, 100);
  },
  async 'a tab that stopped sharing stays out when another opens the evening'({ world, anna, a }) {
    const second = await world.openTab(anna, 1);
    await world.settle(3, 300);
    a.app.leaveEvening();
    await world.settle(2, 300);
    world.edit(a, 'own plan', (S) => void (S.tables[0].x = 500));
    second.app.openEvening('A').catch(() => {});
    await world.settle(10, 5000);
    assert.equal(a.app.sharing(), false);
    assert.equal(a.app.ctx.S.tables[0].x, 500);
    // Opened again by its person, it is shared as before.
    a.app.openEvening('A').catch(() => {});
    await world.settle(3, 300);
    assert.equal(a.app.sharing(), true);
  },
  async 'a late message after a lost answer'({ world, a }) {
    a.fault = 'answer';
    move(world, a, 'a', 100);
    // The retry reads the server, without the message of that change having arrived.
    await world.advance(600);
    while (a.held.length) world.answer(a);
    await world.advance(10);
    world.step++;
    a.fault = 'hang';
    move(world, a, 'b', 200);
    await world.advance(10);
    world.deliver(a, 1000);
    await world.advance(10);
    world.answer(a);
    await world.settle(10, 1000);
    assert.equal(serata(world).t.b.x, 200);
  },
  async 'a group deleted offline while it is being seated'({ world, anna, a, b }) {
    await world.setOnline(anna, false);
    world.edit(a, 'delete group', (S) => void (S.res = []));
    world.edit(b, 'seat', (S) => void Object.assign(S.tables[0], { p: 7, pp: 1 }));
    await world.settle(3, 300);
    world.step++;
    await world.setOnline(anna, true);
    await world.settle(10, 1000);
    assert.ok(serata(world).r['7']);
    assert.equal(serata(world).t.a.p, 7);
  },
};

for (const [name, play] of Object.entries(CASES)) {
  test(`model: ${name}`, async () => {
    const set = await pair();
    try {
      await play(set);
      assert.deepEqual(await set.world.finish(), [], set.world.log.join('\n'));
    } finally {
      set.world.close();
    }
  });
}

test(`model of shared editing, ${RUNS} runs`, { timeout: 1_800_000 }, async (t) => {
  const failures = [];
  const exempted = Object.fromEntries(Object.keys(EXEMPT).map((reason) => [reason, 0]));
  let any = 0;
  for (let seed = FIRST; seed < FIRST + RUNS; seed++) {
    const result = await run(seed);
    for (const reason of result.exempt) exempted[reason]++;
    if (result.exempt.size) any++;
    if (result.problems.length) failures.push(result);
  }
  t.diagnostic(`seeds ${FIRST} to ${FIRST + RUNS - 1}: ${failures.length} failed, ${any} used an exemption`);
  for (const [reason, n] of Object.entries(exempted)) t.diagnostic(`exempt ${reason}: ${n} runs (${EXEMPT[reason]})`);
  if (!failures.length) return;
  const kinds = {};
  for (const f of failures) for (const p of f.problems) kinds[p.split(':')[0]] = (kinds[p.split(':')[0]] ?? 0) + 1;
  // The shortest run of each kind, whole.
  if (process.env.SYNC_MODEL_LOGS) {
    for (const kind of Object.keys(kinds)) {
      const f = failures
        .filter((x) => x.problems.some((p) => p.startsWith(kind)))
        .sort((a, b) => a.log.length - b.log.length)[0];
      writeFileSync(`${process.env.SYNC_MODEL_LOGS}/${kind}.log`, [f.seed, ...f.problems, ...f.log].join('\n'));
    }
  }
  const shortest = [...failures].sort((a, b) => a.log.length - b.log.length)[0];
  assert.fail(
    `${failures.length} of ${RUNS} runs failed (${JSON.stringify(kinds)}), seeds ${failures
      .slice(0, 20)
      .map((f) => f.seed)
      .join(' ')}\nseed ${shortest.seed}:\n${shortest.problems.join('\n')}\n${shortest.log.join('\n')}`,
  );
});
