// Collegamento al server: verifica del codice, canale degli aggiornamenti,
// presenza e serata aperta.
import { serverApi } from '../../sync/api.js';
import { applyView, nextReservationId } from '../../sync/apply.js';
import { CONFIG_KEY, complete, loadConfig, newClientId, saveConfig } from '../../sync/config.js';
import { toDoc } from '../../sync/doc.js';
import { serverKey, Session } from '../../sync/session.js';
import { Updates } from '../../sync/update.js';
import { ctx, forgetSteps, noteStep, rebuildFloor, rev } from '../context.js';
import { press } from '../plan/pointer.js';
import { sharedId } from './ids.js';
import { pendingStore } from './pending.js';
import { live, sharing } from './state.js';

/** Ogni quanto il dispositivo dice al server che è ancora collegato. */
export const PRESENCE_MS = 30000;
/** Dopo quanto riprovare se il canale degli aggiornamenti si chiude. */
export const RECONNECT_MS = 5000;
/** Dopo quanto riprovare a collegarsi se all'avvio il server non risponde. */
export const RETRY_START_MS = 15000;

const OPEN_KEY = CONFIG_KEY + ':open';
let presenceTimer = null;
let reconnectTimer = null;
let retryTimer = null;
let tableCounter = 0;
let pending = null;
let opening = false;
/** True while what the others did is being shown. */
let receiving = false;

live.render = () => (rev.value = rev.peek() + 1);

/** The evening shared last, opened again by itself, and its server. */
const lastOpen = {
  /** The name, if it was shared on that server, or null. */
  get(server) {
    let kept;
    try {
      kept = localStorage.getItem(OPEN_KEY);
    } catch {
      return null;
    }
    try {
      const at = JSON.parse(kept);
      if (at?.name) return at.server === server ? at.name : null;
    } catch {
      // The bare name, as earlier versions of the page saved it.
    }
    return kept;
  },
  set(name, server) {
    try {
      if (name) localStorage.setItem(OPEN_KEY, JSON.stringify({ server, name }));
      else localStorage.removeItem(OPEN_KEY);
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
    pending = pendingStore({ storage, channel, tab: newClientId() });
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
  const settings = applyView(ctx.S, view, what);
  const now = held && ctx.S.tables.find((t) => t.id === held.id);
  if (now) Object.assign(now, { x: held.x, y: held.y });
  if (settings || !what) rebuildFloor();
  ctx.sel = selected ? ctx.S.tables.findIndex((t) => t.id === selected) : -1;
  receiving = true;
  try {
    ctx.refresh();
  } finally {
    receiving = false;
  }
}

function onStatus(status, detail) {
  if (status === 'open') {
    lastOpen.set(detail, live.session.server);
    live.message = '';
    live.offline = null;
    forgetSteps(detail);
  }
  if (status === 'gone') {
    lastOpen.set(null);
    live.offline = null;
    say(`La serata «${detail}» è stata eliminata da un altro dispositivo: le modifiche ora restano su questo.`);
  } else if (status === 'offline') {
    live.lost = true;
    say('Server non raggiungibile: le modifiche partiranno appena torna.');
  } else if (status === 'saved' && live.message.startsWith('Server non raggiungibile')) {
    live.lost = false;
    say('');
  } else live.render();
}

/** Opens again the evening shared last, if the server has it. */
async function reopen() {
  const last = lastOpen.get(live.session.server);
  if (!last || sharing() || opening) return;
  opening = true;
  try {
    await openEvening(last);
  } catch (e) {
    if (e?.status === 404) lastOpen.set(null);
  }
  opening = false;
  sendPresence();
}

function onMessage(msg) {
  if (msg.type === 'hello') {
    live.list = msg.list || [];
    live.connected = true;
    live.lost = false;
    // The news of a deleted evening stays.
    if (!live.message.includes('eliminata da un altro dispositivo')) live.message = '';
    live.render();
    if (sharing()) live.session.reconnected();
    else reopen();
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
  } else live.session?.receive(msg);
}

function openEvents() {
  live.events?.close();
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
    live.connected = false;
    live.lost = true;
    say('Collegamento al server interrotto: riprovo…');
    // Il browser riprova da solo; se ha rinunciato (ad esempio codice cambiato) riproviamo noi.
    if (es.readyState === EventSource.CLOSED) {
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => live.api && openEvents(), RECONNECT_MS);
    }
  };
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
    await api.auth();
  } catch (e) {
    return e;
  }
  disconnect();
  if (live.offline && live.offline.server !== serverKey(api.base)) live.offline = null;
  live.config = c;
  live.api = api;
  if (!c.fromApp) saveConfig(localStorage, c);
  live.session = new Session({ api, client: c.client, by: c.name, onChange: showRemote, onStatus, store: store() });
  live.updates = new Updates({ api, onChange: () => live.render() });
  openEvents();
  presenceTimer = setInterval(sendPresence, PRESENCE_MS);
  await reopen();
  live.render();
  return null;
}

/** Scollega dal server: la pianta resta com'è, le modifiche non sono più condivise. */
export function disconnect() {
  live.events?.close();
  clearInterval(presenceTimer);
  clearTimeout(reconnectTimer);
  clearTimeout(retryTimer);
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

/** Dimentica il collegamento salvato e scollega. */
export function forget() {
  try {
    localStorage.removeItem(CONFIG_KEY);
  } catch {
    // Storage off: there is nothing saved.
  }
  lastOpen.set(null);
  if (live.offline) {
    store().write(null, live.offline.server);
    live.offline = null;
  }
  if (live.config) live.config = { ...live.config, pin: '' };
  disconnect();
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
  const session = recorder();
  if (!session) return;
  const doc = toDoc(ctx.S, newTableId);
  const before = session.view();
  // Where a table passes during a drag is not sent: only where it is left.
  const held = press.peek() === 'drag' ? ctx.S.tables[ctx.sel] : null;
  const known = held && before.t[held.id];
  if (known) Object.assign(doc.t[held.id], { x: known.x, y: known.y });
  const ops = session.change(doc);
  if (!receiving) noteStep(before, ops);
}

/** Apre una serata del server e la mostra. */
export async function openEvening(name) {
  const view = await live.session.openSerata(name);
  nameShared(name);
  showRemote(view, null);
  sendPresence();
}

/** The plan is now the server's evening, not one saved on this device. */
function nameShared(name) {
  ctx.S.name = name;
  delete ctx.S.opened;
}

/** Salva la pianta come serata del server e la apre per modificarla insieme. */
export async function saveEvening(name) {
  const view = await live.session.saveAs(name, toDoc(ctx.S, newTableId));
  nameShared(name);
  showRemote(view, null);
  sendPresence();
}

/** Elimina una serata dal server. */
export async function deleteEvening(name) {
  // Prima si smette di condividerla, così l'avviso di serata eliminata non arriva a chi la elimina.
  if (live.session.name === name) leaveEvening();
  await live.api.remove(name);
}

/** Smette di modificare insieme la serata aperta: la pianta resta su questo dispositivo. */
export function leaveEvening() {
  live.session?.close();
  live.offline = null;
  live.message = '';
  lastOpen.set(null);
  sendPresence();
  live.render();
}

/** Takes up what was kept, so that changes made without the server are not lost. */
async function takeUp(c) {
  const server = serverKey(c.server);
  const last = lastOpen.get(server);
  if (!last || ctx.S.name !== last) return;
  const kept = await store().take(last, server);
  if (!kept) return;
  const offline = new Session({ client: c.client, by: c.name, server, onChange: () => {}, store: store() });
  offline.restore(kept);
  forgetSteps(last);
  live.offline = offline;
}

/** All'avvio: se c'è tutto, si collega da solo. */
export async function startServer(later = (fn, ms) => setTimeout(fn, ms)) {
  const c = loadConfig({ android: window.AndroidApp, storage: window.localStorage, location: window.location });
  live.config = c;
  live.render();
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
