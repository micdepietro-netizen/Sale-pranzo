// Richieste al server delle serate.

/**
 * After this long a request is given up: whether the server has it, or will
 * still get it, is not known.
 */
export const TIMEOUT_MS = 10000;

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
  async function request(method, path, body) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeout);
    let res, data;
    try {
      res = await fetchFn(root + path, {
        method,
        cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-pin': pin },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: abort.signal,
      });
      data = await res.json().catch(() => ({}));
    } catch {
      throw new ServerError(0, 'Server non raggiungibile.');
    } finally {
      clearTimeout(timer);
    }
    // Given up while the answer was being read.
    if (abort.signal.aborted) throw new ServerError(0, 'Server non raggiungibile.');
    if (!res.ok) throw new ServerError(res.status, data.error || `Errore ${res.status} dal server.`);
    return data;
  }
  return {
    base: root,
    ping: () => request('GET', '/api/ping'),
    update: () => request('GET', '/api/update'),
    askUpdate: (action) => request('POST', '/api/update', { action }),
    auth: () => request('POST', '/api/auth', { pin }),
    list: () => request('GET', '/api/list'),
    get: (name) => request('GET', '/api/serata' + q(name)),
    put: (body) => request('POST', '/api/serata', body),
    remove: (name) => request('DELETE', '/api/serata' + q(name)),
    ops: (body) => request('POST', '/api/ops', body),
    presence: (p) => request('POST', '/api/presence', p),
    /** Indirizzo del canale degli aggiornamenti (il codice va nell'indirizzo). */
    eventsUrl: (client) => `${root}/api/events?client=${encodeURIComponent(client)}&pin=${encodeURIComponent(pin)}`,
  };
}
