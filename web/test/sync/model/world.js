// Devices, tabs and network of the model, on a virtual clock. Every answer and
// every message waits until the test lets it through.
import { loadTab } from './load.js';
import { NONE, Server, fields, sameOrder, valueOf, written } from './server.js';

const drain = () => new Promise((done) => setImmediate(done));
/** A channel silent for longer than this must be taken as dead. */
export const SILENT_MS = 45000;
const START = 1_800_000_000_000;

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
  refused = [];
  notices = [];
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

  async openTab(device, slot) {
    const tab = {
      device,
      slot,
      alive: true,
      chan: 'none',
      upAt: Infinity,
      readAt: -1,
      clock: 0,
      known: new Map(device.screenKnown),
      fresh: new Map(),
      held: [],
      queue: [],
      /** "evening seq" of the writes it was told the server has. */
      learned: new Set(),
      listeners: new Map(),
      fault: null,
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
    app.effect(() => {
      const text = [app.view.notice.value, app.view.lasting && app.words.lastingText(app.view.lasting.value)]
        .filter(Boolean)
        .join(' ');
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
    const localStorage = {
      get length() {
        return storage.size;
      },
      key: (i) => [...storage.keys()][i] ?? null,
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => {
        storage.set(k, String(v));
        if (k === 'simSale2') device.screenKnown = new Map(tab.known);
      },
      removeItem: (k) => {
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
        world.server.channels.delete(tab.stream);
        tab.stream = this;
        tab.queue = [];
        tab.chan = 'none';
        world.connectChannel(tab);
      }
      send(text) {
        if (tab.chan === 'up') tab.queue.push(text);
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
      __refused: (list) => {
        for (const c of list) {
          world.refused.push({ device: device.name, step: world.step, k: c.k, id: c.id });
          world.note(`${world.label(tab)} refuses ${c.k} ${c.id ?? ''}`);
        }
      },
    };
  }

  // ---- update channel

  connectChannel(tab) {
    if (!tab.device.online || !this.serverUp) {
      tab.chan = 'down';
      queueMicrotask(() => this.#channelError(tab));
      return;
    }
    tab.chan = 'up';
    tab.upAt = ++this.uniq;
    this.server.channels.add(tab.stream);
    tab.queue = [
      JSON.stringify({ type: 'hello', list: this.server.list() }),
      JSON.stringify({ type: 'presence', list: [...this.server.presence.values()] }),
    ];
  }

  #channelError(tab) {
    if (tab.alive) tab.stream?.onerror?.();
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
      const data = tab.queue.shift();
      const msg = JSON.parse(data);
      if (msg.type === 'ops' && msg.seq === (tab.known.get(msg.name) ?? 0) + 1) tab.known.set(msg.name, msg.seq);
      if (msg.type === 'ops' || msg.type === 'replace') this.note(`${this.label(tab)} gets ${data.slice(0, 160)}`);
      if (msg.type === 'ops') tab.learned.add(`${msg.name} ${msg.seq}`);
      tab.stream.onmessage?.({ data });
    }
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

  request(tab, url, { method, body }) {
    const { pathname, searchParams } = new URL(url);
    const data = body && JSON.parse(body);
    const name = searchParams.get('name') ?? data?.name;
    const what = `${method} ${pathname}${name && pathname !== '/api/presence' ? ` ${name}` : ''}`;
    const quiet = pathname === '/api/presence' || pathname === '/api/auth' || pathname === '/api/update';
    const answered = new Promise((resolve, reject) => {
      const lost = () => reject(new TypeError('network'));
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
        tab.held.push({ arrive: lost, lose: lost });
        return;
      }
      let status = 200;
      let value = { ok: true };
      let seen = null;
      if (pathname === '/api/serata' && method === 'GET') {
        value = this.server.get(name);
        if (value) seen = value.seq;
      } else if (pathname === '/api/serata' && method === 'POST') {
        const existed = this.server.serate.has(name);
        value = this.server.put(data, this.#onWrite(tab));
        if (!value.kept) seen = value.seq;
        if (!value.kept && existed) this.replaced.push({ name, step: this.step, device: tab.device.name });
      } else if (pathname === '/api/serata') {
        this.server.remove(name);
        for (const at of this.writer.keys()) if (at.startsWith(`${name} `)) this.writer.delete(at);
        this.deleted.push({ name, step: this.step, device: tab.device.name });
      } else if (pathname === '/api/ops') value = this.server.ops(data, this.#onWrite(tab));
      else if (pathname === '/api/list') value = this.server.list();
      else if (pathname === '/api/presence') this.server.setPresence(data);
      if (value === null) {
        status = 404;
        value = { error: 'Serata non trovata.' };
      }
      if (!quiet)
        this.note(`${this.label(tab)} ${what} ${status === 200 ? '' : status}${body ? ` ${body.slice(0, 200)}` : ''}`);
      const issued = ++this.uniq;
      const answer = { ok: status === 200, status, json: async () => structuredClone(value) };
      const arrive = () => {
        if (!quiet) this.note(`${this.label(tab)} answer to ${what} (${value.seq ?? status})`);
        if (method === 'POST' && value.seq) tab.learned.add(`${name} ${value.seq}`);
        if (seen !== null && method === 'GET') {
          tab.known.set(name, Math.max(seen, tab.known.get(name) ?? 0));
          tab.fresh.set(name, seen);
          tab.readAt = Math.max(tab.readAt, issued);
        }
        resolve(answer);
      };
      if (fault === 'answer') {
        this.note(`${this.label(tab)} ${what}: answer lost`);
        queueMicrotask(lost);
      } else if (quiet) queueMicrotask(arrive);
      else tab.held.push({ arrive, lose: lost });
    });
    // A fault of the model itself must not pass for a network error.
    answered.catch((e) => {
      if (!(e instanceof TypeError)) this.problems.push(`threw: ${e.stack}`);
    });
    return answered;
  }

  /** Checks a write against what its tab had seen, and records it. */
  #onWrite(tab) {
    const device = tab.device.name;
    return (evening, before, after, seq) => {
      // A channel dead for too short a time to be told from a quiet one.
      const current = this.current(tab) || (tab.chan === 'dead' && this.now - tab.deadAt < SILENT_MS);
      const fresh = tab.fresh.get(evening) ?? null;
      tab.fresh.delete(evening);
      for (const { key, from, to } of written(before, after)) {
        // A seat in a group that is not there is given back by whoever sees it.
        if (key.endsWith('|group') && to === '[null,null]' && from !== NONE && !after.r[JSON.parse(from)[0]]) {
          if (!before.r[JSON.parse(from)[0]]) continue;
        }
        const at = `${evening} ${key}`;
        let last = this.writer.get(at);
        const gone = key.endsWith('|has') && to === 'false';
        // What is deleted takes with it the work on all its fields.
        if (gone) {
          const prefix = `${evening} ${key.split('|')[0]}|`;
          for (const [k, w] of this.writer) if (k.startsWith(prefix) && !(last?.seq >= w.seq)) last = w;
        }
        // Giving back what the other wrote takes nothing from them.
        if (last && last.device !== device && last.value !== to) {
          const thing = `${evening} ${key.split('|')[0]}`;
          const mine = this.edits.filter((e) => e.device === device && `${e.evening} ${e.key.split('|')[0]}` === thing);
          // A value the device wrote before is only carried along by this request.
          const carried = this.history.get(at)?.some((h) => h.value === to && h.by === device);
          const own = mine.filter((e) => e.slot === tab.slot);
          const chose = (list) => list.findLast((e) => e.key === key && e.value === to);
          const edit = (!carried && (chose(own) ?? chose(mine))) ||
            own.at(-1) ||
            mine.at(-1) || { known: -1, current: true };
          // Not unseen when the value taken over is the one the change was made on.
          // Deleted as it was seen, whatever happened to it in between.
          const prefix = `${key.split('|')[0]}|`;
          const asSeen =
            gone &&
            [...fields(before)].every(
              ([k, v]) =>
                !k.startsWith(prefix) ||
                valueOf(edit.saw ?? new Map(), k) === v ||
                // Or as it was before a change of this device still on its way.
                mine.some((e) => `${evening} ${e.key}` === `${evening} ${k}` && e.from === v),
            );
          // Nor is the value this device's change was made on, back again.
          const back = !gone && mine.some((e) => e.key === key && e.from === from);
          const unseen = last.seq > edit.known && !asSeen && !back && (gone || edit.key !== key || edit.from !== from);
          const blind = !edit.current || !current;
          // A request sent again because its answer never came: what was done
          // on top of it cannot be told from a request that was lost.
          const again = this.history
            .get(at)
            ?.some((h) => h.by === device && h.value === to && !h.tab.learned.has(`${evening} ${h.seq}`));
          if (unseen && blind && !again && (fresh === null || last.seq <= fresh)) {
            this.problems.push(
              `overwrite: ${this.label(tab)} wrote ${at} ${from} -> ${to} (seq ${seq}) over ${last.device}'s seq ${last.seq}, ` +
                `having seen ${edit.known}; current at the edit ${edit.current}, at the send ${current}, read ${fresh}`,
            );
          }
        }
        // A value only carried along, which nobody here chose, is not work of this device.
        if (this.edits.some((e) => e.device === device && `${e.evening} ${e.key}` === at && e.value === to)) {
          this.writer.set(at, { device, seq, value: to });
        }
        if (!this.history.has(at)) this.history.set(at, [{ step: 0, value: from }]);
        this.history.get(at).push({ step: this.step, value: to, by: device, tab, seq });
      }
    };
  }

  // ---- what people do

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
    const known = evening === null ? 0 : (tab.known.get(evening) ?? 0);
    const after = app.toDoc(ctx.S, app.newTableId);
    this.note(`${this.label(tab)} ${what} (evening ${evening}, ${current ? 'current' : 'not current'}, seen ${known})`);
    // Also on a plan no longer shared: it takes the place of what was done before.
    {
      for (const { key, from, to } of written(before, after)) {
        this.edits.push({
          local: evening === null,
          device: tab.device.name,
          slot: tab.slot,
          step: this.step,
          evening: evening ?? ctx.S.name,
          key,
          from,
          value: to,
          known,
          current,
          what,
          // Of what is deleted, all that was seen of it.
          saw: fields(before),
        });
      }
    }
    ctx.refresh();
  }

  // ---- checks

  /** Work that neither reached the server nor was said to have been left out. */
  #vanished() {
    const out = [];
    this.edits.forEach((e, i) => {
      if (e.local) return;
      const at = `${e.evening} ${e.key}`;
      const [thing, field] = e.key.split('|');
      const [k, id] = thing.split(' ');
      const history = this.history.get(at) ?? [];
      const equals = (v) => (e.key === 'ro|order' ? v !== NONE && sameOrder(v, e.value) : v === e.value);
      const held = history.filter((h) => h.step <= e.step).at(-1);
      // Held by the server since the edit.
      if (held && equals(held.value)) return;
      if (history.some((h) => h.step >= e.step && equals(h.value))) return;
      const now = this.server.serate.get(e.evening);
      if (now && equals(valueOf(fields(now.doc), e.key))) return;
      // Changed again later in the same tab, or the whole thing removed or put
      // back; in another tab of the device only where it was seen.
      const again = this.edits.slice(i + 1).some((l) => {
        if (l.device !== e.device || l.evening !== e.evening) return false;
        const same = l.key === e.key;
        const whole = l.key === `${thing}|has` || (field === 'has' && l.key.startsWith(`${thing}|`));
        if (l.slot === e.slot) return same || whole;
        return (same && l.from === e.value) || (l.key === `${thing}|has` && l.value === 'false');
      });
      if (again) return;
      // An order of groups one of which was deleted since says nothing any more.
      const removed = (id) =>
        this.history.get(`${e.evening} r ${id}|has`)?.some((h) => h.step >= e.step && h.value === 'false');
      if (e.key === 'ro|order' && JSON.parse(e.value).some(removed)) return;
      // Leaving a group means nothing for a table that another device deleted.
      if (field === 'group' && e.value === '[null,null]' && now && !now.doc.t[id]) return;
      const refused = this.refused.filter((r) => r.device === e.device && r.step >= e.step);
      if (refused.some((r) => r.k === k && (id === undefined || k === 'z' || String(r.id) === id))) return;
      // A seat in a group goes with what was refused of the group.
      if (field === 'group') {
        const groups = [e.from, e.value].map((v) => (v === NONE ? null : JSON.parse(v)[0]));
        if (refused.some((r) => r.k === 'r' && groups.some((g) => String(g) === String(r.id)))) return;
      }
      // Removed or replaced on purpose by the same device, or its deletion said.
      if (this.replaced.some((r) => r.name === e.evening && r.step >= e.step && r.device === e.device)) return;
      // Also a deletion of before the change, on a tab that had not heard of it.
      const told = (step) =>
        this.notices.some(
          (n) => n.device === e.device && n.step >= step && n.text.includes(e.evening) && /eliminat/.test(n.text),
        );
      // Also a late word of an earlier deletion, after the evening was made again.
      if (this.deleted.some((d) => d.name === e.evening) && told(e.step)) return;
      const gone = this.deleted.find((d) => d.name === e.evening && (d.step >= e.step || !now));
      if (gone) {
        if (gone.device === e.device && gone.step >= e.step) return;
        if (told(gone.step)) return;
      }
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
      const keys = [...new Set([...screen.keys(), ...theirs.keys()])].filter(
        (k) => valueOf(screen, k) !== valueOf(theirs, k),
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
    for (const tab of this.allTabs()) tab.fault = null;
    await this.setServer(true);
    for (const device of this.devices) {
      await this.setOnline(device, true);
      if (!device.tabs.some(Boolean)) await this.openTab(device, 0);
    }
    for (const tab of this.allTabs()) {
      if (tab.chan === 'down') this.restoreChannel(tab);
      if (tab.chan === 'dead') this.signal(tab, 'visibilitychange');
    }
    await this.settle(20, 500);
    await this.settle(60, 5000);
    // A channel still dead is left to the page to notice.
    await this.settle(10, 500);
    return [...this.problems, ...this.#differences(), ...this.#vanished(), ...this.#leftovers()];
  }

  close() {
    for (const tab of this.allTabs()) this.closeTab(tab);
  }
}
