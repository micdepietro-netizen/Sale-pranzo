// Richieste al server delle serate.

/**
 * After this long a request is given up: whether the server has it, or will
 * still get it, is not known.
 */
export const TIMEOUT_MS = 10000;

/**
 * The format of the data that the page and the server exchange, named in every
 * request. Raise it together with DataFormat in server/internal/web/format.go.
 */
export const DATA_FORMAT = 2;
/** The server's answer to a page whose format it does not accept any more. */
export const OUTDATED_STATUS = 426;

/** What is said when the server speaks an older format than this page. */
export const SERVER_OLD = 'Il server è da aggiornare: intanto le modifiche restano su questo dispositivo.';
/** An older server does not let the header through from the app's copy: the ping goes without. */
const PING = '/api/ping';

const ageListeners = new Set();
let serverOld = false;

/** Calls heard(older) when the server is found older than this page, or no longer so. */
export function onServerAge(heard) {
  ageListeners.add(heard);
  if (serverOld) heard(true);
  return () => ageListeners.delete(heard);
}

function tellServerAge(older) {
  if (serverOld === older) return;
  serverOld = older;
  for (const heard of ageListeners) heard(older);
}

const listeners = new Set();
let outdated = false;

/**
 * Calls heard() when the server refuses this page as too old, also if it did
 * before. Returns how to stop.
 */
export function onOutdated(heard) {
  listeners.add(heard);
  if (outdated) heard();
  return () => listeners.delete(heard);
}

function tellOutdated() {
  outdated = true;
  for (const heard of listeners) heard();
}

/** Errore di una richiesta: status 0 se il server non risponde. */
export class ServerError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Indirizzo del server senza barre finali; aggiunge http:// se manca. */
export function normalizeBase(address) {
  const a = String(address || '')
    .trim()
    .replace(/\/+$/, '');
  if (!a) return '';
  return /^https?:\/\//i.test(a) ? a : 'http://' + a;
}

/**
 * Richieste al server all'indirizzo base, con il codice di accesso.
 * fetchFn permette di provarle senza rete.
 */
export function serverApi(base, pin, fetchFn = (...a) => fetch(...a), timeout = TIMEOUT_MS) {
  const root = normalizeBase(base);
  const q = (name) => '?name=' + encodeURIComponent(name);
  /** Set when the server may have changed: the next request asks its format first. */
  let unsure = false;
  let checking = null;
  async function request(method, path, body) {
    // Only what writes waits: reading an older server does no harm, and asking it
    // to update itself is the way out.
    if (unsure && method !== 'GET' && path !== '/api/update')
      await (checking ??= current().finally(() => (checking = null)));
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeout);
    let res, data;
    try {
      res = await fetchFn(root + path, {
        method,
        cache: 'no-store',
        headers: {
          'content-type': 'application/json',
          'x-pin': pin,
          ...(path !== PING && { 'x-format': String(DATA_FORMAT) }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: abort.signal,
      });
      data = await res.json().catch(() => ({}));
    } catch {
      // Not given up, so refused at once: by the browser, if the server is older.
      if (path !== PING && !abort.signal.aborted) {
        const ping = await request('GET', PING).catch(() => null);
        if (isOlder(ping)) {
          tellServerAge(true);
          throw new ServerError(0, SERVER_OLD);
        }
      }
      throw new ServerError(0, 'Server non raggiungibile.');
    } finally {
      clearTimeout(timer);
    }
    // Given up while the answer was being read.
    if (abort.signal.aborted) throw new ServerError(0, 'Server non raggiungibile.');
    // While in doubt only a ping can tell that the server is current again.
    if (path !== PING && !unsure) tellServerAge(false);
    if (res.status === OUTDATED_STATUS) tellOutdated();
    if (!res.ok) {
      const error = new ServerError(res.status, data.error || `Errore ${res.status} dal server.`);
      // Seconds to wait before asking again, from a server that says it.
      const after = Number(res.headers?.get('retry-after'));
      if (after > 0) error.retryAfter = after;
      throw error;
    }
    return data;
  }
  /** Whether the ping says that the server is older than this page. */
  const isOlder = (ping) => ping?.app === 'sale-pranzo' && !(ping.format >= DATA_FORMAT);
  /** Asks the server its format: an older one, which may well answer, gets nothing. */
  async function current() {
    const ping = await request('GET', PING);
    const old = isOlder(ping);
    tellServerAge(old);
    if (old) throw new ServerError(0, SERVER_OLD);
    unsure = false;
  }
  return {
    base: root,
    ping: () => request('GET', PING),
    current,
    doubt: () => (unsure = true),
    update: () => request('GET', '/api/update'),
    askUpdate: (action) => request('POST', '/api/update', { action }),
    auth: () => request('POST', '/api/auth', { pin }),
    list: () => request('GET', '/api/list'),
    get: async (name) => {
      const serata = await request('GET', '/api/serata' + q(name));
      // Without the evening in it, the answer is broken: it is not an empty evening.
      if (!serata?.doc || typeof serata.doc !== 'object') throw new ServerError(502, 'Errore dal server.');
      return serata;
    },
    put: (body) => request('POST', '/api/serata', body),
    remove: (name) => request('DELETE', '/api/serata' + q(name)),
    ops: (body) => request('POST', '/api/ops', body),
    presence: (p) => request('POST', '/api/presence', p),
    /** Indirizzo del canale degli aggiornamenti (il codice va nell'indirizzo). */
    eventsUrl: (client) =>
      `${root}/api/events?client=${encodeURIComponent(client)}&pin=${encodeURIComponent(pin)}&format=${DATA_FORMAT}`,
  };
}
