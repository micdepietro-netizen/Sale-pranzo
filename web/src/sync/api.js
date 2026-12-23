// Richieste al server delle serate.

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
export function serverApi(base, pin, fetchFn = (...a) => fetch(...a)) {
  const root = normalizeBase(base);
  const q = (name) => '?name=' + encodeURIComponent(name);
  async function request(method, path, body) {
    let res;
    try {
      res = await fetchFn(root + path, {
        method,
        cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-pin': pin },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ServerError(0, 'Server non raggiungibile.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ServerError(res.status, data.error || `Errore ${res.status} dal server.`);
    return data;
  }
  return {
    base: root,
    ping: () => request('GET', '/api/ping'),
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
