// Collegamento al server: indirizzo, persona, dispositivo e codice.
//
// Arriva, in quest'ordine, dall'app Android, da quanto salvato su questo
// dispositivo o, se la pagina viene dal server, dall'indirizzo della pagina
// (in quel caso mancano solo nome e codice).

export const CONFIG_KEY = 'simSaleServer';

/** Il codice di accesso è di 6 cifre. */
export const validPin = (pin) => /^\d{6}$/.test(String(pin || ''));

/** Collegamento completo: si può provare a collegarsi. */
export const complete = (c) => !!(c && c.server && c.name && validPin(c.pin));

/** Identificativo casuale per questo dispositivo. */
export function newClientId(random = Math.random) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from({ length: 10 }, () => chars[Math.floor(random() * chars.length)]).join('');
}

/** Indirizzo del server se la pagina è servita da lui (/app), altrimenti ''. */
export function serverFromLocation(loc) {
  if (!loc || !/^https?:$/.test(loc.protocol)) return '';
  return /\/app\/?$/.test(loc.pathname) ? loc.origin : '';
}

/**
 * Legge il collegamento.
 * @param {{android?: object, storage?: Storage, location?: Location}} where
 */
export function loadConfig({ android, storage, location } = {}) {
  let c = null;
  try {
    const fromApp = android && typeof android.config === 'function' ? android.config() : null;
    if (fromApp) c = { ...JSON.parse(fromApp), fromApp: true };
  } catch {
    c = null;
  }
  if (!c) {
    try {
      c = JSON.parse(storage?.getItem(CONFIG_KEY) || 'null');
    } catch {
      c = null;
    }
  }
  c = { server: '', name: '', device: '', pin: '', client: '', ...(c || {}) };
  if (!c.server) c.server = serverFromLocation(location);
  return c;
}

/** Salva il collegamento su questo dispositivo (non quello dell'app Android). */
export function saveConfig(storage, c) {
  try {
    const { server, name, device, pin, client } = c;
    storage.setItem(CONFIG_KEY, JSON.stringify({ server, name, device, pin, client }));
  } catch {
    // Archiviazione non disponibile: il collegamento vale solo fino alla chiusura.
  }
}
