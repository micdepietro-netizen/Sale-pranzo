// Collegamento al server: verifica del codice, canale degli aggiornamenti,
// presenza e serata aperta.
import { serverApi } from '../../sync/api.js';
import { applyView, nextReservationId } from '../../sync/apply.js';
import { CONFIG_KEY, complete, newClientId, saveConfig } from '../../sync/config.js';
import { toDoc } from '../../sync/doc.js';
import { Session } from '../../sync/session.js';
import { Updates } from '../../sync/update.js';
import { ctx, forgetArrangement, rebuildFloor } from '../context.js';
import { $ } from '../dom.js';
import { live, sharing } from './state.js';

/** Ogni quanto il dispositivo dice al server che è ancora collegato. */
export const PRESENCE_MS = 30000;
/** Dopo quanto riprovare se il canale degli aggiornamenti si chiude. */
export const RECONNECT_MS = 5000;

const OPEN_KEY = CONFIG_KEY + ':open';
let presenceTimer = null;
let reconnectTimer = null;
let tableCounter = 0;

/** Identificativo nuovo per un tavolo, unico tra i dispositivi. */
export const newTableId = () => `${live.config.client}-${Date.now().toString(36)}${(tableCounter++).toString(36)}`;

/** Identificativo nuovo per una prenotazione: unico tra i dispositivi quando si modifica insieme. */
export function newReservationId() {
  if (!sharing()) return ctx.S.nid++;
  ctx.S.nid = nextReservationId(ctx.S);
  return Date.now() * 1000 + Math.floor(Math.random() * 1000);
}

const say = (m) => {
  live.message = m;
  live.render();
};

/** Mostra quello che arriva dagli altri. */
function showRemote(view, what) {
  const selected = ctx.S.tables[ctx.sel]?.id;
  const settings = applyView(ctx.S, view, what);
  if (settings || !what) {
    rebuildFloor();
    ['doors', 'party', 'merge'].forEach((k) => ($('p-' + k).checked = !!ctx.S.p[k]));
  }
  ctx.sel = selected ? ctx.S.tables.findIndex((t) => t.id === selected) : -1;
  ctx.refresh();
}

function onStatus(status, detail) {
  if (status === 'open') {
    localStorage.setItem(OPEN_KEY, detail);
    live.message = '';
  }
  if (status === 'gone') {
    localStorage.removeItem(OPEN_KEY);
    say(`La serata «${detail}» è stata eliminata da un altro dispositivo: le modifiche ora restano su questo.`);
  } else if (status === 'offline') say('Server non raggiungibile: le modifiche partiranno appena torna.');
  else if (status === 'saved' && live.message.startsWith('Server non raggiungibile')) say('');
  else live.render();
}

function onMessage(msg) {
  if (msg.type === 'hello') {
    live.list = msg.list || [];
    live.connected = true;
    say('');
    if (sharing()) live.session.reconnected();
    sendPresence();
    // Also after a restart: the server may have a new version.
    live.updates.refresh();
  } else if (msg.type === 'list') {
    live.list = msg.list || [];
    live.render();
  } else if (msg.type === 'presence') {
    live.people = msg.list || [];
    live.render();
    ctx.refresh(true);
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
  live.config = c;
  live.api = api;
  if (!c.fromApp) saveConfig(localStorage, c);
  live.session = new Session({ api, client: c.client, by: c.name, onChange: showRemote, onStatus });
  live.updates = new Updates({ api, onChange: () => live.render() });
  openEvents();
  presenceTimer = setInterval(sendPresence, PRESENCE_MS);
  const last = localStorage.getItem(OPEN_KEY);
  if (last) await openEvening(last).catch(() => localStorage.removeItem(OPEN_KEY));
  live.render();
  return null;
}

/** Scollega dal server: la pianta resta com'è, le modifiche non sono più condivise. */
export function disconnect() {
  live.events?.close();
  clearInterval(presenceTimer);
  clearTimeout(reconnectTimer);
  live.session?.close();
  live.updates?.stop();
  Object.assign(live, {
    api: null,
    session: null,
    updates: null,
    events: null,
    connected: false,
    list: [],
    people: [],
    message: '',
  });
  live.render();
}

/** Dimentica il collegamento salvato e scollega. */
export function forget() {
  localStorage.removeItem(CONFIG_KEY);
  localStorage.removeItem(OPEN_KEY);
  disconnect();
}

/** La pianta è cambiata qui: manda le differenze agli altri. */
export function localChanged() {
  if (sharing()) live.session.change(toDoc(ctx.S, newTableId));
}

/** Apre una serata del server e la mostra. */
export async function openEvening(name) {
  const view = await live.session.openSerata(name);
  forgetArrangement();
  showRemote(view, null);
  sendPresence();
}

/** Salva la pianta come serata del server e la apre per modificarla insieme. */
export async function saveEvening(name) {
  const view = await live.session.saveAs(name, toDoc(ctx.S, newTableId));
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
  live.message = '';
  localStorage.removeItem(OPEN_KEY);
  sendPresence();
  live.render();
}
