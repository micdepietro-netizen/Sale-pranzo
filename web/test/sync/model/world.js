// Devices, tabs and network of the model, on a virtual clock. Every answer and
// every message waits until the test lets it through.
//
// The checks excuse only what a page cannot know without the server's help.
// Every excuse is one of EXEMPT, and the runs that used it are counted.
import { DATA_FORMAT } from '../../../src/sync/api.js';
import { ENTRY_KEYS, complete } from '../../../src/state/entries.js';
import { loadTab } from './load.js';
import { NONE, Server, fields, sameOrder, valueOf, written } from './server.js';

const drain = () => new Promise((done) => setImmediate(done));
/** A channel silent for longer than this must be taken as dead. */
export const SILENT_MS = 45000;
const START = 1_800_000_000_000;
/** The server writes its file this long after a change: a crash loses that much. */
const SAVE_DELAY_MS = 400;

export const EXEMPT = {
  unheard:
    'their change had not reached the page when it sent: on its way, lost with a silent channel not yet 45 s old, or made between the read and the send',
  'came-back': 'their change left the value ours was made on, which looks like nobody touched it',
  'in-flight':
    'a request already on its way wrote over a field it did not change: their message, a whole table, cannot say which fields they meant',
  'closed-while-saving':
    'the page was closed before the server answered the saving under a new name: the work stays in the plan of that device, not shared',
  'late-unheard':
    'a request given up landed later and the page was not there to hear it: closed, reloaded, on another evening or without the channel',
  'late-save': 'a whole evening, saved under a new name by a request given up, landed later',
  'dropped-message': 'a message was lost and none followed: found at the next opening of the channel',
  'crash-unknown':
    'the server crashed and lost an accepted change, and the page that made it closed or never saw the number go back',
};

const NONE_KNOWN = { seq: 0, stamp: 0 };

export class World {
  server = new Server();
  now = START;
  timers = [];
  devices = [];
  serverUp = true;
  /** Everything that happened, for a failing run. */
  log = [];
  /** Work done on a shared evening. */
  edits = [];
  notices = [];
  /** Entries of the notice that stays, as each device showed them. */
  told = [];
  /** Requests given up that the server may still receive. */
  late = [];
  /** Writes of the last moments, for a crash to take back. */
  journal = [];
  /** Writes a crash took back: {tab, name, seq, values, known}. */
  crashed = [];
  /** Changes a page dropped because what it had read held them already. */
  already = [];
  /** What requests given up wrote when they landed: {tab, at, to, stamp}. */
  landed = [];
  /** Overwrites the page can find out about later, and then has to repair. */
  duties = [];
  exempt = new Set();
  deleted = [];
  replaced = [];
  /** Every value every field ever had: "evening key" -> [{step, value}]. */
  history = new Map();
  /** Who wrote each field last: "evening key" -> {device, seq}. */
  writer = new Map();
  problems = [];
  step = 0;
  uniq = 10;

  constructor(random) {
    this.random = random;
  }

  note(text) {
    this.log.push(`${this.step} ${((this.now - START) / 1000).toFixed(1)}s ${text}`);
  }

  // ---- time

  #timer(tab, fn, ms, every) {
    const timer = { tab, fn, at: this.now + (ms || 0), every, id: ++this.uniq };
    this.timers.push(timer);
    return timer.id;
  }

  async advance(ms) {
    const end = this.now + ms;
    await drain();
    for (;;) {
      const due = this.timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!due) break;
      this.now = Math.max(this.now, due.at);
      if (due.every) due.at += due.every;
      else this.timers.splice(this.timers.indexOf(due), 1);
      due.fn();
      await drain();
    }
    this.now = end;
  }

  // ---- devices and tabs

  addDevice(name, screen) {
    const config = { server: 'http://s', name, pin: '123456', client: name.toLowerCase() };
    const storage = new Map([['simSaleServer', JSON.stringify(config)]]);
    if (screen) storage.set('simSale2', JSON.stringify(screen));
    const device = { name, client: config.client, storage, online: true, tabs: [null, null], channels: new Set() };
    this.devices.push(device);
    return device;
  }

  allTabs() {
    return this.devices.flatMap((d) => d.tabs.filter(Boolean));
  }

  /** Whether the channel of the tab is as up to date as it can be. */
  current(tab) {
    return tab.chan === 'up' && tab.device.online && this.serverUp && tab.readAt >= tab.upAt;
  }

  /**
   * Whether the page was in a position to know that it had to read before
   * sending: it was told of a loss, or heard nothing for too long.
   */
  behind(tab, name) {
    const read = tab.reads.get(name) ?? -1;
    if (read < (tab.unanswered.get(name) ?? 0)) return true;
    // A sender of what waits for another evening reads before anything.
    if (tab.app?.live.session?.name !== name) return read < 0;
    if (read < tab.lossAt) return true;
    return tab.chan === 'dead' && this.now - tab.deadAt >= SILENT_MS && read < tab.deadStamp;
  }

  async openTab(device, slot) {
    const tab = {
      device,
      slot,
      alive: true,
      chan: 'none',
      upAt: Infinity,
      /** When the last read of each evening that was answered had been asked. */
      reads: new Map(),
      readAt: -1,
      /** Since when the channel owes a read, and each evening its own. */
      lossAt: 0,
      unanswered: new Map(),
      /** What the last read or save of each evening showed. */
      shown: new Map(),
      /** What it has of each evening: {seq, stamp of the newest write}. */
      known: new Map(device.screenKnown),
      /** Stamps of the writes whose message it got, in order. */
      got: new Set(),
      held: [],
      queue: [],
      listeners: new Map(),
      fault: null,
      /** The next channel opens and never says anything. */
      mute: false,
      dropped: false,
    };
    device.tabs[slot] = tab;
    tab.app = await loadTab(this.#globals(tab));
    this.note(`${this.label(tab)} opens`);
    this.#start(tab);
    await this.advance(10);
    return tab;
  }

  label(tab) {
    return `${tab.device.name}.${tab.slot}`;
  }

  closeTab(tab) {
    this.note(`${this.label(tab)} closes`);
    for (const e of tab.saving?.edits ?? []) e.closed = true;
    tab.alive = false;
    tab.device.tabs[tab.slot] = null;
    this.timers = this.timers.filter((t) => t.tab !== tab);
    this.server.channels.delete(tab.stream);
    for (const c of [...tab.device.channels]) if (c.tab === tab) tab.device.channels.delete(c);
  }

  #start(tab) {
    const { app } = tab;
    const { ctx } = app;
    const saved = tab.device.storage.get('simSale2');
    ctx.S = app.restore(saved ? JSON.parse(saved) : null);
    app.rebuildFloor();
    ctx.sel = -1;
    ctx.changed = app.localChanged;
    ctx.refresh = (light = false) => {
      ctx.A = { g: ctx.S.tables.map((t) => ({ id: t.id })) };
      if (!light) ctx.changed();
      app.save();
    };
    ctx.refresh(true);
    let seen = '';
    const entries = new Set();
    app.effect(() => {
      for (const entry of app.view.lasting.value) {
        const id = entry.id ?? entry;
        if (entries.has(id)) continue;
        entries.add(id);
        if (!this.told.some((n) => n.device === tab.device.name && n.id === id)) {
          this.told.push({ device: tab.device.name, step: this.step, entry, id });
        }
      }
      const text = [app.view.notice.value, app.words.lastingText(app.view.lasting.value)].filter(Boolean).join(' ');
      if (!text || text === seen) return;
      seen = text;
      this.notices.push({ device: tab.device.name, step: this.step, text });
      this.note(`${this.label(tab)} notice: ${text}`);
    });
    app.startServer().catch((e) => this.problems.push(`startServer: ${e.stack}`));
  }

  #globals(tab) {
    const world = this;
    const { device } = tab;
    const { storage } = device;
    // As a browser: the other tabs hear of what one of them writes, after it has.
    const tell = (key) =>
      queueMicrotask(() => {
        for (const other of device.tabs.filter((t) => t && t !== tab && t.alive)) {
          for (const fn of other.listeners.get('storage') ?? []) fn({ key });
        }
      });
    const localStorage = {
      get length() {
        return storage.size;
      },
      key: (i) => [...storage.keys()][i] ?? null,
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => {
        if (storage.get(k) !== String(v)) tell(k);
        storage.set(k, String(v));
        if (k === 'simSale2') device.screenKnown = new Map(tab.known);
      },
      removeItem: (k) => {
        if (storage.has(k)) tell(k);
        storage.delete(k);
      },
    };
    class BroadcastChannel {
      constructor() {
        this.tab = tab;
        device.channels.add(this);
      }
      postMessage(data) {
        for (const other of device.channels) {
          if (other !== this) queueMicrotask(() => other.tab.alive && other.onmessage?.({ data }));
        }
      }
      close() {
        device.channels.delete(this);
      }
    }
    class EventSource {
      static CLOSED = 2;
      readyState = 0;
      constructor() {
        this.tab = tab;
        // A page that opens a channel reads the server before sending.
        tab.lossAt = ++world.uniq;
        world.server.channels.delete(tab.stream);
        tab.stream = this;
        tab.queue = [];
        tab.chan = 'none';
        world.connectChannel(tab);
      }
      send(data) {
        if (tab.chan === 'up') tab.queue.push({ data, stamp: world.stamp });
      }
      close() {
        world.server.channels.delete(this);
        if (tab.stream === this) {
          tab.stream = null;
          tab.chan = 'none';
          tab.queue = [];
        }
      }
    }
    const listen = (name, fn) => tab.listeners.set(name, [...(tab.listeners.get(name) ?? []), fn]);
    const unlisten = (name, fn) =>
      tab.listeners.set(
        name,
        (tab.listeners.get(name) ?? []).filter((f) => f !== fn),
      );
    const document = { visibilityState: 'visible', addEventListener: listen, removeEventListener: unlisten };
    const window = { localStorage, BroadcastChannel, addEventListener: listen, removeEventListener: unlisten };
    const now = () => world.now;
    class VirtualDate extends Date {
      constructor(...args) {
        super(...(args.length ? args : [now()]));
      }
      static now = now;
    }
    const math = Object.create(Math);
    math.random = () => world.random();
    const cancel = (id) => (world.timers = world.timers.filter((t) => t.id !== id));
    return {
      window,
      document,
      location: { protocol: 'http:' },
      localStorage,
      BroadcastChannel,
      EventSource,
      fetch: (url, options) => world.request(tab, url, options),
      setTimeout: (fn, ms) => world.#timer(tab, fn, ms),
      clearTimeout: cancel,
      setInterval: (fn, ms) => world.#timer(tab, fn, ms, ms),
      clearInterval: cancel,
      Date: VirtualDate,
      Math: math,
      __compared: (doc, ops) => {
        const there = fields(doc);
        for (const { k, id, v, w } of ops) {
          if (w === undefined) continue;
          // What the change writes and the server already had.
          const [from, to] = [structuredClone(doc), structuredClone(doc)];
          if (id === undefined) {
            from[k] = w;
            to[k] = v;
          } else {
            from[k][id] = w;
            to[k][id] = v;
            if (!v) delete to[k][id];
            if (!w) delete from[k][id];
          }
          for (const c of written(from, to)) {
            if (valueOf(there, c.key) === c.to)
              world.already.push({ device: device.name, key: c.key, value: c.to, read: tab.lastRead });
          }
        }
      },
      __refused: (list) => {
        for (const c of list) world.note(`${world.label(tab)} refuses ${c.k} ${c.id ?? ''}`);
      },
    };
  }

  /** Leaves on the server the evenings as they were saved before the entries. */
  forgetEntries() {
    for (const { doc } of this.server.serate.values()) for (const key of ENTRY_KEYS) delete doc.m[key];
    for (const at of [...this.history.keys()]) {
      if (ENTRY_KEYS.some((k) => at.endsWith(` m ${k}|on`))) this.history.delete(at);
    }
    for (const at of [...this.writer.keys()]) {
      if (ENTRY_KEYS.some((k) => at.endsWith(` m ${k}|on`))) this.writer.delete(at);
    }
    this.note('the evenings have no entries');
  }

  // ---- update channel

  connectChannel(tab) {
    if (tab.mute) {
      tab.mute = false;
      tab.chan = 'dead';
      tab.deadAt = this.now;
      tab.deadStamp = ++this.uniq;
      this.note(`${this.label(tab)} channel opens and says nothing`);
      return;
    }
    if (!tab.device.online || !this.serverUp) {
      tab.chan = 'down';
      queueMicrotask(() => this.#channelError(tab));
      return;
    }
    tab.chan = 'up';
    tab.upAt = ++this.uniq;
    this.server.channels.add(tab.stream);
    tab.queue = [
      { data: JSON.stringify({ type: 'hello', list: this.server.list() }) },
      { data: JSON.stringify({ type: 'presence', list: [...this.server.presence.values()] }) },
    ];
  }

  #channelError(tab) {
    if (!tab.alive) return;
    tab.lossAt = ++this.uniq;
    tab.stream?.onerror?.();
  }

  /** The channel breaks and the page is told. The browser retries by itself. */
  breakChannel(tab) {
    if (tab.chan === 'down' || !tab.stream) return;
    this.note(`${this.label(tab)} channel down`);
    this.server.channels.delete(tab.stream);
    tab.chan = 'down';
    tab.queue = [];
    this.#channelError(tab);
  }

  /** The channel stops carrying anything and nobody is told. */
  killChannel(tab) {
    if (tab.chan !== 'up') return;
    this.note(`${this.label(tab)} channel dies silently`);
    this.server.channels.delete(tab.stream);
    tab.chan = 'dead';
    tab.deadAt = this.now;
    tab.deadStamp = ++this.uniq;
    tab.queue = [];
  }

  restoreChannel(tab) {
    if (tab.chan !== 'down' || !tab.stream) return;
    if (!tab.device.online || !this.serverUp) return;
    this.note(`${this.label(tab)} channel back`);
    this.connectChannel(tab);
  }

  /** Delivers up to n messages of the channel. */
  deliver(tab, n = 1) {
    for (let i = 0; i < n && tab.alive && tab.chan === 'up' && tab.queue.length; i++) {
      const { data, stamp } = tab.queue.shift();
      const msg = JSON.parse(data);
      const known = tab.known.get(msg.name) ?? NONE_KNOWN;
      if (msg.type === 'ops' && msg.seq === known.seq + 1) {
        tab.known.set(msg.name, { seq: msg.seq, stamp: Math.max(stamp, known.stamp) });
        tab.got.add(stamp);
        const on = tab.app.live.session?.name === msg.name;
        for (const d of this.duties) {
          if (d.tab !== tab || !on) continue;
          if (d.kind === 'flight' && d.theirs === stamp && !tab.got.has(d.mine)) d.active = true;
          if (d.kind === 'late' && d.mine === stamp) d.active = true;
        }
      }
      if (msg.type === 'ops' || msg.type === 'replace') this.note(`${this.label(tab)} gets ${data.slice(0, 160)}`);
      tab.stream.onmessage?.({ data });
    }
  }

  /** The server drops what does not fit in the buffer of a device. */
  dropMessage(tab) {
    const at = tab.queue.map((m, i) => (JSON.parse(m.data).type === 'ops' ? i : -1)).filter((i) => i >= 0);
    if (!at.length) return;
    const i = at[Math.floor(this.random() * at.length)];
    this.note(`${this.label(tab)} loses ${tab.queue[i].data.slice(0, 80)}`);
    tab.queue.splice(i, 1);
    tab.dropped = true;
  }

  swapMessages(tab) {
    if (tab.queue.length < 2) return;
    const i = Math.floor(this.random() * (tab.queue.length - 1));
    if (JSON.parse(tab.queue[i].data).type === 'hello') return;
    this.note(`${this.label(tab)} messages out of order`);
    [tab.queue[i], tab.queue[i + 1]] = [tab.queue[i + 1], tab.queue[i]];
  }

  /** The page is shown again, or the network is back. */
  signal(tab, name) {
    this.note(`${this.label(tab)} ${name}`);
    for (const fn of tab.listeners.get(name) ?? []) fn();
  }

  async setOnline(device, online) {
    if (device.online === online) return;
    device.online = online;
    this.note(`${device.name} ${online ? 'online' : 'offline'}`);
    for (const tab of device.tabs.filter(Boolean)) {
      if (!online) {
        this.#loseAnswers(tab);
        this.breakChannel(tab);
      } else {
        this.restoreChannel(tab);
        this.signal(tab, 'online');
      }
    }
    await drain();
  }

  async setServer(up) {
    if (this.serverUp === up) return;
    this.serverUp = up;
    this.note(`server ${up ? 'up' : 'down'}`);
    for (const tab of this.allTabs()) {
      if (!up) {
        this.#loseAnswers(tab);
        this.breakChannel(tab);
      } else this.restoreChannel(tab);
    }
    await drain();
  }

  // ---- requests

  #loseAnswers(tab) {
    for (const held of tab.held.splice(0)) held.lose();
  }

  /** Lets the oldest, or any, waiting answer arrive. */
  answer(tab, index = 0) {
    const [held] = tab.held.splice(index, 1);
    held?.arrive();
  }

  request(tab, url, { method, body, signal }) {
    const { pathname, searchParams } = new URL(url);
    const data = body && JSON.parse(body);
    const name = searchParams.get('name') ?? data?.name;
    const what = `${method} ${pathname}${name && pathname !== '/api/presence' ? ` ${name}` : ''}`;
    const quiet =
      pathname === '/api/presence' ||
      pathname === '/api/auth' ||
      pathname === '/api/update' ||
      pathname === '/api/ping';
    const issued = ++this.uniq;
    const sent = { known: new Map(tab.known), behind: this.behind(tab, name) };
    // What is sent for an evening that is not the open one gets no messages:
    // it knows only what its own read showed.
    if (tab.app?.live.session?.name !== name) sent.known.set(name, tab.shown.get(name) ?? NONE_KNOWN);
    const answered = new Promise((resolve, reject) => {
      const lost = () => {
        // Only a change unanswered, or the channel, says something may be missed.
        if (pathname === '/api/ops') tab.unanswered.set(name, ++this.uniq);
        reject(new TypeError('network'));
      };
      const hold = (entry) => {
        tab.held.push(entry);
        return entry;
      };
      let held = null;
      let late = null;
      signal?.addEventListener('abort', () => {
        if (held) tab.held = tab.held.filter((h) => h !== held);
        if (late) late.givenUp = true;
        if (!tab.alive) return;
        this.note(`${this.label(tab)} gives up ${what}`);
        lost();
      });
      // A request that never leaves.
      const fault = quiet ? null : tab.fault;
      if (!quiet) tab.fault = null;
      if (!tab.device.online || !this.serverUp || fault === 'request') {
        if (!quiet) this.note(`${this.label(tab)} ${what}: request lost`);
        queueMicrotask(lost);
        return;
      }
      // A request on its way for a long time, which never gets there.
      if (fault === 'hang') {
        this.note(`${this.label(tab)} ${what}: request on its way`);
        held = hold({ arrive: lost, lose: lost });
        return;
      }
      // One that gets there after the page has given it up.
      if (fault === 'late' && method === 'POST' && (pathname === '/api/ops' || pathname === '/api/serata')) {
        this.note(`${this.label(tab)} ${what}: request delayed ${body.slice(0, 200)}`);
        const doc = structuredClone(this.server.serate.get(name)?.doc);
        late = { tab, name, pathname, data, sent: { ...sent, doc }, givenUp: false };
        this.late.push(late);
        return;
      }
      // Refused by something on the way, before or after the server did it. After
      // is also a write of the server that fails: done in memory, sent to the
      // others, and answered 503.
      const error = fault === 'error' || fault === 'errorAfter';
      let status = 200;
      let value = { ok: true };
      let stamp = 0;
      let deleted = null;
      if (fault === 'error') value = null;
      else if (pathname === '/api/serata' && method === 'GET') {
        value = this.server.get(name);
        stamp = value?.stamp ?? 0;
        if (value) delete value.stamp;
      } else if (pathname === '/api/serata' && method === 'POST') {
        const existed = this.server.serate.has(name);
        value = this.server.put(data, this.#onWrite(tab, sent));
        if (!value.kept) stamp = this.stamp;
        if (!value.kept && existed) this.replaced.push({ name, step: this.step, device: tab.device.name });
      } else if (pathname === '/api/serata') {
        this.server.remove(name);
        for (const at of this.writer.keys()) if (at.startsWith(`${name} `)) this.writer.delete(at);
        this.journal = this.journal.filter((j) => j.name !== name);
        deleted = { name, step: this.step, device: tab.device.name, until: Infinity };
        this.deleted.push(deleted);
      } else if (pathname === '/api/ops') value = this.server.ops(data, this.#onWrite(tab, sent));
      else if (pathname === '/api/list') value = this.server.list();
      else if (pathname === '/api/presence') this.server.setPresence(data);
      // A page asks the format before it writes again.
      else if (pathname === '/api/ping') value = { app: 'sale-pranzo', format: DATA_FORMAT };
      if (error) {
        status = fault === 'errorAfter' && method !== 'GET' ? 503 : 502;
        value = { error: 'Errore dal server.' };
      } else if (value === null) {
        status = 404;
        value = { error: 'Serata non trovata.' };
      }
      if (!quiet)
        this.note(`${this.label(tab)} ${what} ${status === 200 ? '' : status}${body ? ` ${body.slice(0, 200)}` : ''}`);
      const answer = { ok: status === 200, status, json: async () => structuredClone(value) };
      const arrive = () => {
        if (deleted) deleted.until = this.step;
        if (!quiet) this.note(`${this.label(tab)} answer to ${what} (${value.seq ?? status})`);
        if (status >= 500 && pathname === '/api/ops') tab.unanswered.set(name, ++this.uniq);
        if (status === 200 && value.seq && name && !value.kept) this.#learns(tab, name, value.seq, stamp, sent);
        if (status === 200 && method === 'GET') {
          tab.readAt = Math.max(tab.readAt, issued);
          tab.reads.set(name, Math.max(tab.reads.get(name) ?? -1, issued));
        }
        resolve(answer);
      };
      if (fault === 'answer') {
        this.note(`${this.label(tab)} ${what}: answer lost`);
        queueMicrotask(lost);
      } else if (quiet) queueMicrotask(arrive);
      else held = hold({ arrive, lose: lost });
    });
    // A fault of the model itself must not pass for a network error.
    answered.catch((e) => {
      if (!(e instanceof TypeError)) this.problems.push(`threw: ${e.stack}`);
    });
    return answered;
  }

  /** A read or a save tells the page what the server has. A POST of ops does not. */
  #learns(tab, name, seq, stamp, sent) {
    if (!stamp) return;
    tab.shown.set(name, { seq, stamp });
    tab.lastRead = stamp;
    const known = tab.known.get(name) ?? NONE_KNOWN;
    // A number gone back: the server lost something, and the page can tell.
    const back = seq < (sent.known.get(name)?.seq ?? 0);
    if (back) for (const c of this.crashed) if (c.tab === tab && c.name === name && c.seq > seq) c.known = true;
    if (!back && seq < known.seq) return;
    tab.known.set(name, { seq, stamp: Math.max(stamp, known.stamp) });
  }

  /** A request given up reaches the server after all. */
  land(index) {
    const ready = this.late.filter((l) => l.givenUp);
    const l = ready[index % ready.length];
    if (!l || !this.serverUp) return;
    this.late.splice(this.late.indexOf(l), 1);
    this.note(`${this.label(l.tab)} delayed ${l.pathname} ${l.name} lands`);
    if (l.pathname === '/api/ops') this.server.ops(l.data, this.#onWrite(l.tab, l.sent, true));
    else {
      const existed = this.server.serate.has(l.name);
      const r = this.server.put(l.data, this.#onWrite(l.tab, l.sent, true));
      if (!r.kept && existed) {
        this.exempt.add('late-save');
        this.replaced.push({ name: l.name, step: this.step, device: l.tab.device.name });
      }
    }
  }

  /** The server dies before writing its file: the last changes are gone. */
  async crash() {
    this.note('server crashes');
    while (this.journal.length && this.journal.at(-1).at > this.now - SAVE_DELAY_MS) {
      const j = this.journal.pop();
      if (j.prev) this.server.serate.set(j.name, j.prev);
      else this.server.serate.delete(j.name);
      this.writer = j.writer;
      for (const list of this.history.values()) while (list.length && list.at(-1).stamp >= j.stamp) list.pop();
      this.duties = this.duties.filter((d) => d.mine < j.stamp);
      this.note(`lost: ${j.name} seq ${j.seq} of ${this.label(j.tab)}`);
      this.crashed.push({ tab: j.tab, name: j.name, seq: j.seq, values: j.values, known: false });
    }
    await this.setServer(false);
  }

  /** Checks a write against what its tab had when it sent it, and records it. */
  #onWrite(tab, sent, late = false) {
    const device = tab.device.name;
    return (evening, before, after, seq) => {
      const stamp = (this.stamp = ++this.uniq);
      const changes = written(before, after);
      this.journal.push({
        at: this.now,
        name: evening,
        seq,
        stamp,
        tab,
        prev: structuredClone(this.server.serate.get(evening)),
        writer: new Map(this.writer),
        values: changes.map(({ key, to }) => ({ at: `${evening} ${key}`, to })),
      });
      for (const { key, from, to } of changes) {
        const at = `${evening} ${key}`;
        // A seat in a group that is not there is given back by whoever sees it:
        // not work of a person, but what the others find there from now on.
        if (key.endsWith('|group') && to === '[null,null]' && from !== NONE) {
          const group = JSON.parse(from)[0];
          const back = this.history.get(`${evening} r ${group}|has`)?.at(-1);
          const orphan = !after.r[group] && !before.r[group];
          // The group came back after the page had sent the seat away.
          const unheard =
            !late && !sent.behind && back?.value === 'true' && back.stamp > (sent.known.get(evening)?.stamp ?? 0);
          if (orphan || unheard) {
            if (unheard) this.exempt.add('unheard');
            // What is there now, of whoever chose before: writing it again takes
            // nothing from them.
            const chosen = this.writer.get(at);
            if (orphan && chosen) this.writer.set(at, { ...chosen, value: to });
            this.history.get(at)?.push({ step: this.step, value: to, stamp });
            continue;
          }
        }
        const [thing] = key.split('|');
        const gone = key.endsWith('|has') && to === 'false';
        let last = this.writer.get(at);
        const newer = (w) => w && !(last?.stamp >= w.stamp) && (last = w);
        // What is deleted takes with it the work on all its fields; what comes
        // back comes over its deletion.
        if (gone) for (const [k, w] of this.writer) if (k.startsWith(`${evening} ${thing}|`)) newer(w);
        if (from === NONE) newer(this.writer.get(`${evening} ${thing}|has`));
        const mine = this.edits.filter((e) => e.device === device && e.evening === evening);
        if (late) this.landed.push({ tab, at, to, stamp });
        if (late) {
          const then = valueOf(fields(sent.doc ?? before), key);
          // Whether what it wrote over was work of its own device.
          const own = this.history.get(at)?.at(-1)?.by === device;
          if (then !== from)
            this.duties.push({ kind: 'late', tab, evening, key, to, own, mine: stamp, step: this.step });
        } else if (last && last.device !== device && last.value !== to) {
          // Giving back what the other wrote takes nothing from them.
          this.#overwrite({ tab, sent, evening, key, from, to, gone, last, mine, stamp, seq, before });
        }
        // A value only carried along, which nobody here chose, is not work of this device.
        // Over what this same device wrote, its own it stays.
        if (mine.some((e) => e.key === key && e.value === to) || this.writer.get(at)?.device === device) {
          this.writer.set(at, { device, stamp, value: to });
        }
        if (!this.history.has(at)) this.history.set(at, [{ step: 0, value: from, stamp: 0 }]);
        this.history.get(at).push({ step: this.step, value: to, by: device, stamp });
      }
      // An order that only gains or loses groups is held all the same.
      const [was, now] = [valueOf(fields(before), 'ro|order'), valueOf(fields(after), 'ro|order')];
      if (was !== now && sameOrder(was, now)) {
        const key = `${evening} ro|order`;
        if (!this.history.has(key)) this.history.set(key, [{ step: 0, value: was, stamp: 0 }]);
        this.history.get(key).push({ step: this.step, value: now, stamp });
      }
      return stamp;
    };
  }

  #overwrite({ tab, sent, evening, key, from, to, gone, last, mine, stamp, seq, before }) {
    const at = `${evening} ${key}`;
    // Of the order only what the lists have in common counts.
    const equals = (a, b) => (key === 'ro|order' && a !== NONE && b !== NONE ? sameOrder(a, b) : a === b);
    if (equals(last.value, to)) return;
    const own = mine.filter((e) => e.slot === tab.slot);
    const chosen = (list) => list.findLast((e) => e.key === key && equals(e.value, to));
    const edit = chosen(own) ?? chosen(mine);
    // The person had their change in front of them, at any of the times they chose it.
    if (mine.some((e) => e.key === key && equals(e.value, to) && e.known >= last.stamp)) return;
    const prefix = `${key.split('|')[0]}|`;
    const asSeen =
      gone &&
      edit &&
      [...fields(before)].every(
        ([k, v]) =>
          !k.startsWith(prefix) ||
          valueOf(edit.saw, k) === v ||
          // Or as it was before a change of this device still on its way.
          mine.some((e) => e.key === k && e.from === v),
      );
    if (asSeen || (!gone && from !== NONE && mine.some((e) => e.key === key && equals(e.from, from)))) {
      this.exempt.add('came-back');
      return;
    }
    const had = sent.known.get(evening)?.stamp ?? 0;
    // Putting back what a request given up wrote over brings back what was
    // there, also a value that another request had only carried along.
    const carriedInFlight = (d) => d.kind === 'flight' && d.evening === evening && d.key === key && d.to === to;
    // Never of a setting: each travels by itself.
    if (!edit && !key.startsWith('m ') && this.duties.some(carriedInFlight)) {
      this.exempt.add('in-flight');
      return;
    }
    // When what is being written over got there, which may be after the choice
    // of whoever chose it: the same value carried along since.
    // Of a table that is not there, when it went.
    const has = from === NONE ? this.history.get(`${evening} ${key.split('|')[0]}|has`)?.at(-1)?.stamp : 0;
    const there = Math.max(last.stamp, this.history.get(at)?.at(-1)?.stamp ?? 0, has ?? 0);
    if (there > had && !sent.behind) {
      this.exempt.add('unheard');
      // Only carried along: the page has to give it back once it hears of theirs.
      const carried = !edit || this.history.get(at)?.some((h) => h.by === tab.device.name && h.value === to);
      if (carried && from !== NONE && !key.endsWith('|has')) {
        this.duties.push({ kind: 'flight', tab, evening, key, to, theirs: last.stamp, mine: stamp, step: this.step });
      }
      return;
    }
    this.problems.push(
      `overwrite: ${this.label(tab)} wrote ${at} ${from} -> ${to} (seq ${seq}) over ${last.device}'s #${last.stamp}, ` +
        `having at the edit #${edit?.known} and at the send #${had}${sent.behind ? ', without the read it owed' : ''}`,
    );
  }

  /** What the page had to repair once it could tell. */
  #unrepaired() {
    const out = [];
    for (const d of this.duties) {
      const serata = this.server.serate.get(d.evening);
      if (!serata || valueOf(fields(serata.doc), d.key) !== d.to) continue;
      // Written since: what is there now is not what this request left.
      if (this.history.get(`${d.evening} ${d.key}`)?.at(-1)?.stamp !== d.mine) continue;
      // Chosen since by someone.
      if (this.edits.some((e) => e.step >= d.step && e.evening === d.evening && e.key === d.key && e.value === d.to)) {
        continue;
      }
      if (d.kind === 'flight' && !d.key.startsWith('m ')) {
        this.exempt.add('in-flight');
        continue;
      }
      if (!d.active) {
        this.exempt.add('late-unheard');
        continue;
      }
      // Its own later request, taken back with a notice: nothing is owed to it.
      const [kind, id] = d.key.split('|')[0].split(' ');
      if (d.own && this.#told({ device: d.tab.device.name, evening: d.evening, step: 0 }, kind, id)) continue;
      out.push(`overwrite: ${d.kind}: ${this.label(d.tab)} left ${d.evening} ${d.key} at ${d.to} after it heard`);
    }
    return out;
  }

  /** A notice that stays until closed is there again after the page is reloaded. */
  async #forgotten() {
    const out = [];
    for (const device of this.devices) {
      const got = this.told.filter((n) => n.device === device.name);
      if (!got.length) continue;
      for (const tab of device.tabs.filter(Boolean)) this.closeTab(tab);
      const tab = await this.openTab(device, 0);
      const shown = tab.app.view.lasting.value;
      // A later deletion of the same evening takes the place of the earlier one.
      const same = (e, n) =>
        (e.id ?? e) === n.id || (e.kind === 'deleted' && n.entry.kind === e.kind && e.name === n.entry.name);
      const missing = got.filter((n) => !shown.some((e) => same(e, n)));
      if (missing.length) out.push(`forgotten: ${device.name} no longer shows ${JSON.stringify(missing[0].entry)}`);
    }
    return out;
  }

  // ---- what people do

  /**
   * Saves the plan under a new name. What is done until the answer belongs to
   * the evening that will be on screen.
   */
  save(tab, name) {
    const job = { name, edits: [], open: true };
    tab.saving = job;
    const over = (saved) => {
      job.open = false;
      if (saved) for (const e of job.edits) Object.assign(e, { evening: name, local: false, known: this.stamp });
    };
    tab.app.saveEvening(name).then(
      () => over(true),
      () => over(false),
    );
  }

  /** The evening whose work the tab is doing, or null: a plan of this device only. */
  sharedEvening(tab) {
    const { app } = tab;
    const name = app.ctx.S.name;
    if (app.sharing() && app.live.session.name === name) return name;
    let last = null;
    try {
      last = JSON.parse(tab.device.storage.get('simSaleServer:open'))?.name;
    } catch {
      // None.
    }
    return last === name ? name : null;
  }

  /** A change of the plan on screen, made by fn(S), and recorded. */
  edit(tab, what, fn) {
    const { app } = tab;
    const { ctx } = app;
    const evening = this.sharedEvening(tab);
    const before = app.toDoc(ctx.S, app.newTableId);
    if (fn(ctx.S, app) === false) return;
    const current = this.current(tab);
    const known = evening === null ? 0 : (tab.known.get(evening)?.stamp ?? 0);
    const after = app.toDoc(ctx.S, app.newTableId);
    this.note(
      `${this.label(tab)} ${what} (evening ${evening}, ${current ? 'current' : 'not current'}, seen #${known}) ${written(
        before,
        after,
      )
        .map((c) => `${c.key} ${c.from} -> ${c.to}`)
        .join('; ')}`,
    );
    // Also on a plan no longer shared: it takes the place of what was done before.
    {
      for (const { key, from, to } of written(before, after)) {
        const edit = {
          local: evening === null,
          device: tab.device.name,
          slot: tab.slot,
          step: this.step,
          evening: evening ?? ctx.S.name,
          key,
          from,
          value: to,
          known,
          what,
          // Of what is deleted, all that was seen of it.
          saw: fields(before),
        };
        this.edits.push(edit);
        if (tab.saving?.open) tab.saving.edits.push(edit);
      }
    }
    ctx.refresh();
  }

  // ---- checks

  /** Whether the notice the device showed since the step names the thing. */
  #told(e, k, id) {
    const names = new Set();
    if (k === 't') names.add(id);
    else if (k === 'ro') names.add('L’ordine delle prenotazioni');
    else if (k === 'z' || k === 'm') names.add('L’assetto delle sale');
    else {
      for (const [at, list] of this.history) {
        if (at === `${e.evening} r ${id}|name`)
          for (const h of list) h.value !== NONE && names.add(JSON.parse(h.value));
      }
      for (const x of this.edits) {
        if (x.key !== `r ${id}|name`) continue;
        for (const v of [x.from, x.value]) if (v !== NONE) names.add(JSON.parse(v));
      }
      // A group added with no name of its own in the record.
      for (const x of this.edits) {
        const n = x.saw.get(`r ${id}|name`);
        if (n) names.add(JSON.parse(n));
      }
    }
    return this.told.some(
      (n) =>
        n.device === e.device &&
        n.step >= e.step &&
        n.entry.kind === 'unsent' &&
        n.entry.items.some((i) => names.has(i.name)),
    );
  }

  /** Work that neither reached the server nor was said to have been left out. */
  #vanished() {
    const out = [];
    this.edits.forEach((e, i) => {
      if (e.closed) return void this.exempt.add('closed-while-saving');
      if (e.local) return;
      const at = `${e.evening} ${e.key}`;
      const [thing, field] = e.key.split('|');
      const [k, id] = thing.split(' ');
      const history = this.history.get(at) ?? [];
      const equals = (v) => (e.key === 'ro|order' ? v !== NONE && sameOrder(v, e.value) : v === e.value);
      const held = history.filter((h) => h.step <= e.step).at(-1);
      // Held by the server since the edit.
      if (held && equals(held.value)) return;
      // Held since, or written after what the person had seen: already so.
      if (history.some((h) => (h.step >= e.step || h.stamp > e.known) && equals(h.value))) return;
      const now = this.server.serate.get(e.evening);
      if (now && equals(valueOf(fields(now.doc), e.key))) return;
      // Changed again later in the same tab, or the whole thing removed or put
      // back; in another tab of the device only where it was seen.
      const again = this.edits.slice(i + 1).some((l) => {
        if (l.device !== e.device || l.evening !== e.evening) return false;
        const same = l.key === e.key;
        const whole = l.key === `${thing}|has` || (field === 'has' && l.key.startsWith(`${thing}|`));
        if (l.slot === e.slot) return same || whole;
        // Seen: of an order, as far as what the two lists have in common.
        return (same && l.from !== NONE && equals(l.from)) || (l.key === `${thing}|has` && l.value === 'false');
      });
      if (again) return;
      // An order of groups one of which was deleted since says nothing any more.
      const removed = (id) =>
        this.history
          .get(`${e.evening} r ${id}|has`)
          ?.some((h) => (h.step >= e.step || h.stamp > e.known) && h.value === 'false');
      if (e.key === 'ro|order' && JSON.parse(e.value).some(removed)) return;
      // Leaving a group means nothing for a table that another device deleted.
      if (field === 'group' && e.value === '[null,null]' && now && !now.doc.t[id]) return;
      if (this.#told(e, k, k === 'm' || k === 'z' ? undefined : id)) return;
      // A seat in a group goes with what was said of the group.
      if (field === 'group') {
        const groups = [e.from, e.value].map((v) => (v === NONE ? null : JSON.parse(v)[0]));
        // Also the group the table is left in, when what was refused is its deletion.
        groups.push(now?.doc.t[id]?.p);
        if (groups.some((g) => g != null && this.#told(e, 'r', String(g)))) return;
      }
      // Removed or replaced on purpose by the same device, or its deletion said.
      if (this.replaced.some((r) => r.name === e.evening && r.step >= e.step && r.device === e.device)) return;
      // Also a deletion of before the change, on a tab that had not heard of it.
      const told = (step) =>
        this.notices.some(
          (n) => n.device === e.device && n.step >= step && n.text.includes(e.evening) && /eliminat/.test(n.text),
        ) ||
        // Said again with the same words: a new entry of the notice that stays.
        this.told.some(
          (n) => n.device === e.device && n.step >= step && n.entry.kind === 'deleted' && n.entry.name === e.evening,
        );
      // Also a late word of an earlier deletion, after the evening was made again.
      if (this.deleted.some((d) => d.name === e.evening) && told(e.step)) return;
      const gone = this.deleted.find((d) => d.name === e.evening && (d.step >= e.step || d.until >= e.step || !now));
      if (gone) {
        // Asked by this device, and not yet answered when the change was made.
        if (gone.device === e.device && (gone.step >= e.step || gone.until >= e.step)) return;
        if (told(gone.step)) return;
      }
      // Already so in what the page compared with, and changed after that read.
      const stale = this.already.some(
        (a) =>
          a.device === e.device &&
          a.key === e.key &&
          equals(a.value) &&
          history.some((h) => h.stamp > a.read && !equals(h.value)),
      );
      if (stale) return void this.exempt.add('unheard');
      // Written over by a request of this device given up, landing after the
      // change was made, with no message of it reaching the page.
      const over = this.landed.some(
        (l) => l.tab.device.name === e.device && l.at === at && l.stamp > e.known && !l.tab.got.has(l.stamp),
      );
      if (over) return void this.exempt.add('late-unheard');
      // Taken back by a crash, with no way for its page to know.
      const crash = this.crashed.find(
        (c) => c.tab.device.name === e.device && c.values.some((v) => v.at === at && equals(v.to)),
      );
      if (crash && !(crash.known && crash.tab.alive)) return void this.exempt.add('crash-unknown');
      out.push(
        `vanished: ${e.device}.${e.slot} step ${e.step} «${e.what}» ${at} ${e.from} -> ${e.value}; server has ${now ? valueOf(fields(now.doc), e.key) : 'no evening'}`,
      );
    });
    return out;
  }

  #differences() {
    const out = [];
    for (const tab of this.allTabs()) {
      const name = this.sharedEvening(tab);
      if (name === null) continue;
      const serata = this.server.serate.get(name);
      if (!serata) continue;
      if (!tab.app.sharing() || tab.app.live.session.name !== name) {
        out.push(`diverged: ${this.label(tab)} shows ${name} but does not share it`);
        continue;
      }
      const screen = fields(tab.app.toDoc(tab.app.ctx.S, tab.app.newTableId));
      const theirs = fields(serata.doc);
      // A setting that an evening saved before them does not say yet stays as
      // each device has it.
      // So does a number of tables not given yet, on any evening.
      const unsaid = (k) =>
        ENTRY_KEYS.some((e) => k === `m ${e}|on` && serata.doc.m[e] === undefined) &&
        (!complete(serata.doc.m) || k === 'm stock|on');
      const keys = [...new Set([...screen.keys(), ...theirs.keys()])].filter(
        (k) => valueOf(screen, k) !== valueOf(theirs, k) && !unsaid(k),
      );
      if (keys.length) {
        out.push(
          `diverged: ${this.label(tab)} on ${name}: ${keys.map((k) => `${k} shows ${valueOf(screen, k)} server ${valueOf(theirs, k)}`).join('; ')}`,
        );
      }
    }
    return out;
  }

  #leftovers() {
    const out = [];
    for (const device of this.devices) {
      for (const [key, text] of device.storage) {
        if (!key.startsWith('simSaleServer:pending:')) continue;
        const r = JSON.parse(text);
        if (r.ops.length) out.push(`still waiting: ${device.name} ${r.name}: ${JSON.stringify(r.ops).slice(0, 200)}`);
      }
    }
    for (const { name, doc } of this.server.serate.values()) {
      for (const t of Object.values(doc.t)) {
        if (t.p != null && !doc.r[t.p])
          out.push(`orphan: ${name} table ${t.id} is of group ${t.p}, which is not there`);
      }
    }
    return out;
  }

  /** Lets everything through for a while. */
  async settle(rounds, chunk) {
    for (let i = 0; i < rounds; i++) {
      for (const tab of this.allTabs()) {
        this.deliver(tab, 1000);
        while (tab.held.length) this.answer(tab);
      }
      await this.advance(chunk);
    }
  }

  /** Everything reconnects; then the problems of the whole run. */
  async finish() {
    this.step++;
    this.note('everything reconnects');
    for (const tab of this.allTabs()) Object.assign(tab, { fault: null, mute: false });
    await this.setServer(true);
    await this.advance(11000);
    while (this.late.some((l) => l.givenUp)) this.land(0);
    for (const device of this.devices) {
      await this.setOnline(device, true);
      if (!device.tabs.some(Boolean)) await this.openTab(device, 0);
    }
    for (const tab of this.allTabs()) if (tab.chan === 'down') this.restoreChannel(tab);
    // A channel still dead is left to the page to notice.
    await this.settle(20, 500);
    await this.settle(60, 5000);
    await this.settle(10, 500);
    for (const tab of this.allTabs()) {
      if (!tab.dropped || !this.#differences().some((d) => d.startsWith(`diverged: ${this.label(tab)}`))) continue;
      this.exempt.add('dropped-message');
      this.signal(tab, 'visibilitychange');
    }
    await this.settle(20, 500);
    // With nobody doing anything, nothing more may be written.
    const written = () => JSON.stringify([...this.server.serate.values()].map((s) => [s.name, s.seq]));
    const quiet = written();
    await this.settle(20, 5000);
    if (written() !== quiet) this.problems.push(`restless: ${quiet} became ${written()}`);
    const problems = [
      ...this.problems,
      ...this.#differences(),
      ...this.#vanished(),
      ...this.#unrepaired(),
      ...this.#leftovers(),
    ];
    return [...problems, ...(await this.#forgotten())];
  }

  close() {
    for (const tab of this.allTabs()) this.closeTab(tab);
  }
}
