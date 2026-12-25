// Collegamento al server: verifica del codice, canale degli aggiornamenti,
// presenza e serata aperta.
import { onServerAge, serverApi } from '../../sync/api.js';
import { applyView, nextReservationId } from '../../sync/apply.js';
import { analyze } from '../../checks/analyze.js';
import { buildFloor } from '../../plan/floor.js';
import { CONFIG_KEY, complete, loadConfig, newClientId, saveConfig } from '../../sync/config.js';
import { applyOps, canonical, diff, tablesOf, toDoc } from '../../sync/doc.js';
import { reconcile } from '../../sync/merge.js';
import { MAX_RETRY_MS, serverKey, Session } from '../../sync/session.js';
import { Updates } from '../../sync/update.js';
import { ctx, forgetArrangement, forgetSteps, noteStep, rebuildFloor, rev } from '../context.js';
import { press, dragged } from '../plan/pointer.js';
import { sharedId } from './ids.js';
import { pendingStore } from './pending.js';
import { live, sharing, usingCopy } from './state.js';
import { deleted, keep, recall } from './words.js';

onServerAge((older) => {
  live.serverOld = older;
  live.render();
});

/** Ogni quanto il dispositivo dice al server che è ancora collegato. */
export const PRESENCE_MS = 30000;
/**
 * A channel that says nothing for this long is opened again; the wait doubles,
 * up to MAX_RETRY_MS.
 */
export const RECONNECT_MS = 5000;
/** Dopo quanto riprovare a collegarsi se all'avvio il server non risponde. */
export const RETRY_START_MS = 15000;
/**
 * After this long without a message the channel is taken for dead. The server's
 * keepalive is a comment, which the page cannot see; but the others' presence
 * and the echo of its own arrive at least every PRESENCE_MS.
 */
export const SILENT_MS = PRESENCE_MS + 10000;

const OPEN_KEY = CONFIG_KEY + ':open';
/**
 * The same under a key that v3.0.1 does not know: a page of it, left open beside
 * this one, drops what it cannot read under the other.
 */
const SHARED_KEY = CONFIG_KEY + ':shared';
let presenceTimer = null;
let reconnectTimer = null;
let reconnectMs = RECONNECT_MS;
/** The saving under another name under way: {was, sent, last}, or null. */
let saving = null;
let retryTimer = null;
let tableCounter = 0;
let pending = null;
/** The evening being opened, or null. */
let opening = null;
/** The last request to open one. */
let asked = null;
/** Sending what waits for other evenings: {name, session, done} of the current one. */
let delivering = null;
let sweeping = false;
let sweepAgain = false;
/** When the channel last brought something; 0 while it is not open. */
let heardAt = 0;
const listening = () => Date.now() - heardAt < SILENT_MS;
let watching = false;
/** The person stopped sharing on this tab, and has opened no evening since. */
let stopped = false;
/**
 * Under this goes what this tab sends: another tab of the same browser is the
 * same device to the others, but what one changes the other must show.
 */
const TAB = newClientId();
const senderOf = (config) => `${config.client}#${TAB}`;
/** True while what the others did is being shown. */
let receiving = false;

live.render = () => (rev.value = rev.peek() + 1);

/** The evening shared last, opened again by itself, and its server. */
const lastOpen = {
  /** The name, if it was shared on that server, or null. */
  get(server) {
    const read = (key) => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    };
    const json = (text) => {
      try {
        return JSON.parse(text);
      } catch {
        return null;
      }
    };
    const kept = read(OPEN_KEY);
    const open = json(kept);
    // A bare name is what v3.0.1 writes: the latest word, also after the server went back to it.
    if (kept && !open?.name) return kept;
    const shared = json(read(SHARED_KEY));
    if (shared?.server === server) return shared.name;
    return open?.server === server ? open.name : null;
  },
  set(name, server) {
    try {
      for (const key of [OPEN_KEY, SHARED_KEY]) {
        if (name) localStorage.setItem(key, JSON.stringify({ server, name }));
        else localStorage.removeItem(key);
      }
    } catch {
      // Storage full or off: the evening is not reopened by itself.
    }
  },
};

/** Made once: every session of this tab writes the same record. */
function store() {
  if (!pending) {
    let storage;
    try {
      storage = window.localStorage;
    } catch {
      // Storage off: nothing is kept.
    }
    const channel = window.BroadcastChannel ? new BroadcastChannel('simSaleServer:pending') : null;
    pending = pendingStore({ storage, channel, tab: newClientId(), changed: tellApp });
  }
  return pending;
}

/** Identificativo nuovo per un tavolo, unico tra i dispositivi. */
export const newTableId = () => `${live.config.client}-${Date.now().toString(36)}${(tableCounter++).toString(36)}`;

/** Identificativo nuovo per una prenotazione: unico tra i dispositivi quando si modifica insieme. */
export function newReservationId() {
  if (!sharing() && !live.offline) return ctx.S.nid++;
  ctx.S.nid = nextReservationId(ctx.S);
  return sharedId();
}

const say = (m) => {
  live.message = m;
  live.render();
};

/** Mostra quello che arriva dagli altri. */
function showRemote(view, what) {
  const selected = ctx.S.tables[ctx.sel]?.id;
  // A table being dragged stays under the finger: where it is goes at the end.
  const held = press.peek() === 'drag' ? ctx.S.tables[ctx.sel] : null;
  // So do the other records of the same table, which move with it.
  const carried = new Set(dragged().map((t) => t.id));
  const places = new Map(ctx.S.tables.filter((t) => carried.has(t.id)).map((t) => [t.id, { x: t.x, y: t.y }]));
  const before = new Map(ctx.S.tables.map((t) => [t.id, canonical(t)]));
  const settings = applyView(ctx.S, view, what);
  const now = held && ctx.S.tables.find((t) => t.id === held.id);
  // Changed by others, also when the message that says by whom was lost.
  const after = new Map(ctx.S.tables.map((t) => [t.id, canonical(t)]));
  for (const [id, was] of before) if (after.get(id) !== was && !ctx.editors.has(id)) ctx.editors.set(id, '');
  if (now) {
    Object.assign(now, { x: held.x, y: held.y });
    for (const t of ctx.S.tables) Object.assign(t, places.get(t.id));
  }
  if (settings || !what) rebuildFloor();
  ctx.sel = selected ? ctx.S.tables.findIndex((t) => t.id === selected) : -1;
  receiving = true;
  try {
    ctx.refresh();
  } finally {
    receiving = false;
  }
}

/** Table labels of a document, by id: they follow the positions. */
function labels(doc) {
  const tables = tablesOf(doc);
  const p = { ...ctx.S.p, ...doc.m };
  const env = { p, floor: buildFloor(p), zones: doc.z, order: ctx.S.sim.order, resById: (id) => doc.r[id] };
  const { g } = analyze(tables, env, true);
  return new Map(tables.map((t, i) => [t.id, g[i].id]));
}

/** The changes not sent because someone else changed the same things. */
function onConflicts(conflicts, { name, by, from, before, theirs }) {
  const onScreen = sharing() && live.session.name === name && ctx.S.name === name;
  // The name kept by the server is of whoever changed the evening last.
  const person = from ? live.people.find((p) => p.client === from.split('#')[0])?.name : by;
  const who = !person || person === live.config.name ? '' : person;
  const kept = labels(before);
  // A table deleted here is only in theirs, and one deleted on both sides only
  // in the change that was refused.
  let there;
  const label = (id, was) =>
    (onScreen && ctx.A.g[ctx.S.tables.findIndex((t) => t.id === id)]?.id) ||
    kept.get(id) ||
    (there ??= labels(theirs)).get(id) ||
    (was && labels({ ...theirs, t: { ...theirs.t, [id]: was } }).get(id));
  const items = conflicts.map(({ k, id, gone, freed, mine, theirs: other }) => {
    if (k === 't') return { gone, ...(freed && { freed }), name: label(id, mine) || 'Un tavolo' };
    if (k === 'r') return { gone, name: other?.n || mine?.n || before.r[id]?.n || 'Una prenotazione' };
    return { gone, name: k === 'ro' ? 'L’ordine delle prenotazioni' : 'L’assetto delle sale' };
  });
  if (onScreen) {
    for (const id of Object.keys({ ...before.t, ...theirs.t })) {
      if (canonical(before.t[id]) !== canonical(theirs.t[id])) ctx.editors.set(id, who);
    }
  }
  keep({ kind: 'unsent', items, by: who, evening: onScreen ? '' : name });
}

/** What was sent over changes of others that this page never heard of, or cannot put back. */
function onUnsure(things, { name, doc }) {
  const onScreen = sharing() && live.session.name === name && ctx.S.name === name;
  let kept;
  const items = things.map(({ k, id, value }) => {
    if (k === 't') {
      const shown = onScreen && ctx.A.g[ctx.S.tables.findIndex((t) => t.id === id)]?.id;
      return { name: shown || (kept ??= labels(doc)).get(id) || 'un tavolo' };
    }
    if (k === 'r') return { name: value.n || 'una prenotazione' };
    return { name: k === 'z' ? 'le zone libere' : 'l’assetto delle sale' };
  });
  keep({ kind: 'over', items, evening: onScreen ? '' : name });
}

/** Says that the evening was deleted; onScreen when the plan shown is that one. */
function gone(name, onScreen = ctx.S.name === name) {
  if (onScreen) {
    lastOpen.set(null);
    live.offline = null;
    live.message = deleted(name, true);
  }
  keep({ kind: 'deleted', name, onScreen });
  live.render();
}

/** The plan on screen is that evening, with these changes in it. */
function onPlan(name, ops) {
  // With "opened", it is a copy of this device that has the same name.
  if (ctx.S.name !== name || ctx.S.opened) return false;
  const doc = toDoc(ctx.S, newTableId);
  return !diff(doc, applyOps(doc, ops)).length;
}

/** The evening this tab records or would open again, if any. */
const toReopen = () => live.offline?.name ?? lastOpen.get(live.session.server);

/** Something has come from the server: it is not lost, if nothing waits to reach it. */
function heard() {
  if (!live.lost || live.session?.unsent) return;
  live.lost = false;
  if (live.message.startsWith('Server non raggiungibile')) live.message = '';
  live.render();
}

function onStatus(status, detail) {
  if (status === 'heard') return live.connected && heard();
  if (status === 'missing') {
    if (toReopen() === detail) leftShared();
  } else if (status === 'open') {
    stopped = false;
    lastOpen.set(detail, live.session.server);
    live.message = '';
    live.offline = null;
    ctx.editors.clear();
    forgetSteps(detail);
  }
  if (status === 'gone') gone(detail);
  else if (status === 'offline') {
    live.lost = true;
    say('Server non raggiungibile: le modifiche partiranno appena torna.');
  } else if (status === 'saved' && live.message.startsWith('Server non raggiungibile')) {
    live.lost = false;
    say('');
  } else live.render();
}

/** The plan on screen is no longer the shared one: it does not come back by itself. */
export function leftShared() {
  lastOpen.set(null);
  live.offline = null;
}

/** Opens again the evening shared last, if it is still the one on screen. */
async function reopen() {
  // What this tab was recording, also when another tab has moved on since.
  const last = toReopen();
  if (!last || stopped || sharing() || opening) return;
  if (ctx.S.name !== last) return leftShared();
  // What is done while it is being read, or if it cannot be read, must not be lost.
  if (!live.offline) record(live.config, last);
  const wanted = () => ctx.S.name === last && toReopen() === last;
  try {
    await openEvening(last, wanted);
  } catch {
    // Not there now: tried again, unless it was found deleted (see onStatus).
  }
  sendPresence();
}

/**
 * Sends what waits for the evenings that are not open, without touching the
 * screen.
 */
async function sendWaiting() {
  if (sweeping) {
    sweepAgain = true;
    return;
  }
  if (!live.api) return;
  sweeping = true;
  const { api, config, session } = live;
  const { server } = session;
  const busyWith = (name) => name === session.name || name === live.offline?.name || name === opening;
  try {
    do {
      sweepAgain = false;
      for (const { name } of await store().waiting(server)) {
        if (live.api !== api) return;
        if (name === session.name && session.open) await session.adopt();
        if (busyWith(name)) continue;
        const kept = await store().take(name, server);
        // Opened while it was being taken: whoever opens it sends it.
        if (!kept?.ops.length || live.api !== api || busyWith(name)) continue;
        const other = new Session({
          api,
          client: config.client,
          sender: senderOf(config),
          by: config.name,
          server,
          store: store(),
          listening: () => false,
          onChange: () => {},
          // A page closed while it was being told may have forgotten only which
          // evening was open: the plan it left still has the changes.
          onStatus: (status) => status === 'gone' && gone(name, onPlan(name, kept.ops)),
          onConflicts,
          onUnsure,
          later: () => {},
        });
        delivering = { name, session: other, done: other.deliver(kept) };
        await delivering.done;
        delivering = null;
      }
    } while (sweepAgain);
  } finally {
    delivering = null;
    sweeping = false;
  }
}

function onMessage(msg) {
  heardAt = Date.now();
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  reconnectMs = RECONNECT_MS;
  if (msg.type !== 'hello') heard();
  if (msg.type === 'hello') {
    live.list = msg.list || [];
    live.connected = true;
    live.lost = false;
    // The news of a deleted evening stays.
    if (!live.message.includes('eliminata da un altro dispositivo')) live.message = '';
    live.render();
    if (sharing()) {
      live.session.reconnected();
      sendWaiting();
    } else {
      // An evening being read right now may have been read before this channel.
      live.session?.hold();
      reopen().then(sendWaiting);
    }
    // While an evening is being opened it is told at the end: an earlier word
    // without it could reach the server last.
    if (!opening) sendPresence();
    // Also after a restart: the server may have a new version.
    live.updates.refresh();
  } else if (msg.type === 'list') {
    live.list = msg.list || [];
    live.render();
  } else if (msg.type === 'presence') {
    live.people = msg.list || [];
    live.render();
  } else {
    noteEditor(msg);
    live.session?.receive(msg);
  }
}

/** Remembers who changed which table, for what "Annulla" cannot take back. */
function noteEditor(msg) {
  const session = live.session;
  if (!session || msg.name !== session.name || msg.from === session.sender) return;
  if (msg.type === 'replace') {
    ctx.editors.clear();
    forgetArrangement();
  }
  if (msg.type !== 'ops') return;
  const name = live.people.find((p) => p.client === msg.from?.split('#')[0])?.name;
  const who = name === live.config.name ? '' : name;
  for (const op of msg.ops) if (op.k === 't') ctx.editors.set(op.id, who);
}

function openEvents() {
  live.events?.close();
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  heardAt = 0;
  // A read asked before this may be older than what the channel missed.
  live.session?.hold();
  // The server may not be the one of before when the channel opens again.
  // Connecting has just asked it; a channel that replaces another has not.
  if (live.events) live.api.doubt();
  const es = new EventSource(live.api.eventsUrl(live.config.client));
  live.events = es;
  es.onmessage = (e) => {
    try {
      onMessage(JSON.parse(e.data));
    } catch {
      // Messaggio non leggibile: si ignora, la numerazione farà rileggere la serata.
    }
  };
  es.onerror = () => {
    if (live.events !== es) return;
    // The channel cannot read the status: a request says whether this page is refused.
    live.api.doubt();
    live.api.list().catch(() => {});
    heardAt = 0;
    live.connected = false;
    live.lost = true;
    // Others may change things before the channel is back.
    live.session?.hold();
    say('Collegamento al server interrotto: riprovo…');
    // The browser retries by itself, unless it gave up or its retry hangs.
    expectMessage();
  };
  expectMessage();
}

/** Opens the channel again if nothing comes from it for a while. */
function expectMessage() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    reconnectMs = Math.min(MAX_RETRY_MS, reconnectMs * 2);
    if (live.api) openEvents();
  }, reconnectMs);
}

/**
 * A page shown again, or a network back, may have a channel that is dead
 * without saying so: a new one is opened, and until it speaks the server is
 * read before anything is sent.
 */
function listenAgain() {
  if (live.api) openEvents();
}

function watchPage() {
  if (watching) return;
  watching = true;
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') listenAgain();
    });
  }
  window.addEventListener?.('online', listenAgain);
  // Another tab has opened again the evening that the plan here has the name
  // of: what is done here from now on is for it.
  window.addEventListener?.('storage', (e) => {
    if (e.key !== OPEN_KEY || stopped || !live.session || sharing() || live.offline) return;
    if (toReopen() !== ctx.S.name) return;
    // At once: it cannot be reopened while another evening is being opened.
    record(live.config, ctx.S.name);
    reopen();
  });
}

function everyPresence() {
  if (heardAt && !listening()) listenAgain();
  sendPresence();
  // An evening that could not be opened again is tried again.
  if (sharing()) sendWaiting();
  else reopen().then(sendWaiting);
}

/** Dice agli altri chi siamo, quale serata e quale tavolo abbiamo aperti. */
export function sendPresence() {
  if (!live.api || !live.connected) return;
  const { client, name, device } = live.config;
  live.api
    .presence({ client, name, device, serata: live.session?.name || '', sel: ctx.S.tables[ctx.sel]?.id || '' })
    .catch(() => {});
}

/**
 * Collega al server. Restituisce null se va bene, altrimenti l'errore
 * (con status 0 se il server non risponde).
 */
export async function connect(config) {
  const c = { ...config, client: config.client || newClientId() };
  if (!complete(c)) return { status: -1, message: 'Servono indirizzo, nome e codice di 6 cifre.' };
  const api = serverApi(c.server, c.pin);
  try {
    // An older server may take what a newer page sends: asked before anything.
    await api.current();
    await api.auth();
  } catch (e) {
    return e;
  }
  disconnect();
  if (live.offline && live.offline.server !== serverKey(api.base)) live.offline = null;
  live.config = c;
  live.api = api;
  if (!c.fromApp) saveConfig(localStorage, c);
  live.session = new Session({
    api,
    client: c.client,
    sender: senderOf(c),
    by: c.name,
    // While the evening is saved under another name, what the others do to the
    // one left behind is not for the screen.
    onChange: (view, what) => saving || showRemote(view, what),
    onStatus,
    onConflicts,
    onUnsure,
    store: store(),
    listening,
  });
  const updates = new Updates({
    api,
    onChange: () => live.render(),
    onTick: () => live.updatesUI.onTick(),
    onResult: (result) => live.updatesUI.onResult(updates, result),
  });
  live.updates = updates;
  watchPage();
  openEvents();
  presenceTimer = setInterval(everyPresence, PRESENCE_MS);
  await reopen();
  sendWaiting();
  live.render();
  return null;
}

/** Scollega dal server: la pianta resta com'è, what waits stays kept. */
export function disconnect() {
  live.events?.close();
  clearInterval(presenceTimer);
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  reconnectMs = RECONNECT_MS;
  clearTimeout(retryTimer);
  delivering?.session.close();
  live.session?.close();
  live.updates?.stop();
  Object.assign(live, {
    api: null,
    session: null,
    updates: null,
    events: null,
    connected: false,
    lost: false,
    list: [],
    people: [],
    message: '',
  });
  live.render();
}

/** The server whose changes are kept. */
const keptServer = () => live.session?.server ?? serverKey(live.config?.server);

/** Changes not yet sent to the server, for all its evenings. */
export async function waitingCount() {
  const list = await store().waiting(keptServer());
  const kept = list.reduce((n, e) => n + e.count, 0);
  // Storage off or full: at least what the open evening holds.
  return kept || (live.session?.unsent ? 1 : 0);
}

/** How many changes of the server are kept and not accepted yet, read at once. */
export const changesWaiting = () => store().count(keptServer());

/** What the Android app was last told. */
let told;

/**
 * The app remembers whether changes wait in its copy, so that the next start
 * opens it first. The page of the server has a storage of its own: it is silent.
 */
function tellApp() {
  const app = window.AndroidApp;
  if (!usingCopy() || !app?.waitingChanges) return;
  const waits = changesWaiting() > 0;
  if (waits !== told) app.waitingChanges((told = waits));
}

/** Drops what waits for the server, for every evening. */
function dropWaiting() {
  const server = keptServer();
  delivering?.session.discard();
  live.session?.discard();
  return store().drop(server);
}

/** Dimentica il collegamento salvato e scollega. Drops what waits. */
export async function forget() {
  try {
    localStorage.removeItem(CONFIG_KEY);
  } catch {
    // Storage off: there is nothing saved.
  }
  const dropped = dropWaiting();
  leftShared();
  if (live.config) live.config = { ...live.config, pin: '' };
  disconnect();
  await dropped;
}

/** What records the changes of this moment, or null. */
function recorder() {
  if (sharing()) return live.session;
  // Another evening is on screen: what happens to it is not for the shared one.
  if (live.offline && ctx.S.name !== live.offline.name) live.offline = null;
  return live.offline;
}

/** La pianta è cambiata qui: manda le differenze agli altri. */
export function localChanged() {
  if (saving) {
    // It belongs to the evening that will be on screen: sent once it is there.
    if (ctx.S.name === saving.was) {
      saving.last = toDoc(ctx.S, newTableId);
      return;
    }
    saving = null;
  }
  const session = recorder();
  if (!session) return;
  const doc = toDoc(ctx.S, newTableId);
  const before = session.view();
  // Where a table passes during a drag is not sent: only where it is left.
  const held = press.peek() === 'drag' ? [ctx.S.tables[ctx.sel], ...dragged()] : [];
  for (const id of new Set(held.map((t) => t?.id))) {
    const known = before.t[id];
    if (known && doc.t[id]) Object.assign(doc.t[id], { x: known.x, y: known.y });
  }
  const ops = session.change(doc);
  if (!receiving) noteStep(before, ops);
}

/** Waits for the sending of what was kept for the evening, if under way. */
const settled = (name) => (delivering?.name === name ? delivering.done : null);

/** Apre una serata del server e la mostra; not at all when wanted() turns false. */
export async function openEvening(name, wanted) {
  const mine = { name };
  asked = mine;
  opening = name;
  try {
    await settled(name);
    const view = await live.session.openSerata(name, wanted);
    if (!view) return;
    // Another evening takes the screen: the saving has nothing more to carry.
    saving = null;
    nameShared(name);
    forgetArrangement();
    showRemote(view, null);
    live.session.mend();
  } finally {
    // One given up may end while another is being opened.
    if (asked === mine) opening = null;
  }
  sendPresence();
  sendWaiting();
}

/** The plan is now the server's evening, not one saved on this device. */
function nameShared(name) {
  ctx.S.name = name;
  delete ctx.S.opened;
}

/**
 * Puts an evening made by this page on the server, without touching the screen:
 * open it after. With keep, one of that name stays as it is and the answer says so.
 */
export async function createEvening(name, doc, keep) {
  await settled(name);
  const { session, config } = live;
  // The open one is replaced: what waits for it goes, the news is not for this page.
  if (!keep && session.name === name) {
    session.close();
    detach();
  }
  const r = await live.api.put({ name, by: config.name, client: senderOf(config), doc, keep });
  if (!r.kept) await store().drop(session.server, name);
  return !r.kept;
}

/** Salva la pianta come serata del server e la apre per modificarla insieme. */
export async function saveEvening(name) {
  await settled(name);
  const { session, config } = live;
  const sent = toDoc(ctx.S, newTableId);
  // Open, recorded while it waits to be opened again, or being opened again.
  const shown = ctx.S.name === lastOpen.get(session.server) ? ctx.S.name : null;
  const from = session.name ?? live.offline?.name ?? shown;
  // Saving the open evening again only sends the changes: there is no wait.
  if (session.name === name) {
    const view = await session.saveAs(name, sent);
    nameShared(name);
    showRemote(view, null);
    sendPresence();
    sendWaiting();
    return;
  }
  const job = { was: ctx.S.name, sent, last: sent };
  saving = job;
  // A page closed now keeps the work in its plan, and does not replace it with
  // the evening it is leaving.
  if (from !== null) lastOpen.set(null);
  let view;
  try {
    view = await session.saveAs(name, sent);
  } catch (e) {
    if (saving === job) saving = null;
    // What was done meanwhile is for the evening it was done on.
    if (from !== null && live.session === session) {
      if (session.name === from || live.offline?.name === from) lastOpen.set(from, session.server);
      if (session.name === from) {
        if (ctx.S.name === job.was) carry(job, session.view(), config.name);
      } else if (live.offline?.name !== from) keepFor(from, job);
      else if (ctx.S.name === job.was) localChanged();
    }
    throw e;
  }
  if (saving === job) saving = null;
  // Still the plan that was saved, or the saved evening opened meanwhile.
  if (ctx.S.name === job.was || ctx.S.name === name) {
    nameShared(name);
    carry(job, session.view() ?? view, config.name);
    lastOpen.set(name, session.server);
  } else {
    // A plan of this device took the screen: the saved evening gets its changes.
    session.change(applyOps(view, made(job)));
    session.close();
    leftShared();
  }
  sendPresence();
  sendWaiting();
}

/** What was done on the plan while its saving was under way. */
const made = ({ sent, last }) =>
  diff(sent, last).map((o) => ({ ...o, w: o.id === undefined ? sent[o.k] : (sent[o.k][o.id] ?? null) }));

/** Records it for an evening that is not the open one, to be sent from there. */
function keepFor(name, job) {
  const ops = made(job);
  if (!ops.length) return;
  store().write({ server: live.session.server, name, base: job.sent, ops, n: 1 });
  sendWaiting();
}

/**
 * Shows view with what was done while waiting on top of it, which is then sent
 * like any other change: not where view has something else by now.
 */
function carry(job, view, by) {
  const { ops, conflicts } = reconcile(view, made(job));
  if (conflicts.length) onConflicts(conflicts, { name: ctx.S.name, by, before: job.last, theirs: view });
  showRemote(applyOps(view, ops), null);
}

/** The open evening is no longer shared: the plan stays on this device. */
function detach() {
  // This tab left on purpose: it does not come back by itself.
  stopped = true;
  leftShared();
  live.message = '';
  sendPresence();
  live.render();
}

/** Elimina una serata dal server. */
export async function deleteEvening(name) {
  await settled(name);
  const { server } = live.session;
  // Prima si smette di condividerla, così l'avviso di serata eliminata non arriva a chi la elimina.
  if (live.session.name === name) {
    live.session.close();
    detach();
  }
  await live.api.remove(name);
  await store().drop(server, name);
}

/** Smette di modificare insieme: the changes not yet sent are dropped. */
export function leaveEvening() {
  const dropped = dropWaiting();
  detach();
  return dropped;
}

/** Starts recording, without the server, the changes to the plan shown. */
function record(c, name) {
  const offline = new Session({
    client: c.client,
    by: c.name,
    server: serverKey(c.server),
    onChange: () => {},
    store: store(),
    listening: () => false,
  });
  offline.restore({ name, base: toDoc(ctx.S, newTableId), ops: [], n: 0 });
  forgetSteps(name);
  live.offline = offline;
  return offline;
}

/** Takes up what was kept, so that changes made without the server are not lost. */
async function takeUp(c) {
  const server = serverKey(c.server);
  const last = lastOpen.get(server);
  if (!last || ctx.S.name !== last) return;
  // Recorded from this moment on the plan as it is shown, also when another open
  // tab holds what waits: nothing done here goes unnoticed.
  const offline = record(c, last);
  // What closed tabs left is shown, so that changes are compared with it.
  if (await offline.adopt()) {
    applyView(ctx.S, offline.view(), null);
    rebuildFloor();
    ctx.refresh();
  }
}

const savedConfig = () =>
  loadConfig({ android: window.AndroidApp, storage: window.localStorage, location: window.location });

/**
 * For a state with no name, as v3.0.1 saves it: the evening shared last on the
 * server this device connects to, or null. With none left to reopen by v3.0.1,
 * the plan is work of the person, not to be replaced: the kept one is forgotten.
 */
export function sharedName() {
  try {
    if (localStorage.getItem(OPEN_KEY) === null) lastOpen.set(null);
  } catch {
    return null;
  }
  const { server } = savedConfig();
  return server ? lastOpen.get(serverKey(server)) : null;
}

/** All'avvio: se c'è tutto, si collega da solo. */
export async function startServer(later = (fn, ms) => setTimeout(fn, ms)) {
  const c = savedConfig();
  live.config = c;
  tellApp();
  live.render();
  recall();
  if (!(c.server && c.name && c.pin)) return;
  await takeUp(c);
  const attempt = async () => {
    if (live.api) return;
    const error = await connect(live.config);
    if (!error) return;
    if (error.status === 0) {
      // Server spento o Tailscale non attivo: si riprova da soli.
      live.lost = true;
      say('Il server non risponde: riprovo tra poco. Intanto la pianta resta su questo dispositivo.');
      retryTimer = later(attempt, RETRY_START_MS);
    } else say(error.message);
  };
  await attempt();
}
