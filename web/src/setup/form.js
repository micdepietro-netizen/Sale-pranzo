// Pagina di configurazione dell'app Android: controlli dei campi e verifica
// del collegamento al server.
import { DATA_FORMAT, SERVER_OLD, normalizeBase, serverApi } from '../sync/api.js';
import { validPin } from '../sync/config.js';

/** Campi della configurazione, nell'ordine della pagina. */
export const FIELDS = ['server', 'name', 'device', 'pin'];

/** Controlla i campi; restituisce gli errori per campo (vuoto se va tutto bene). */
export function checkFields(f) {
  const errors = {};
  const server = String(f.server || '').trim();
  if (!server) errors.server = 'Scrivi l’IP Tailscale del server, ad esempio 100.64.0.5.';
  else if (/\s/.test(server)) errors.server = 'L’indirizzo non può contenere spazi.';
  if (!String(f.name || '').trim()) errors.name = 'Scrivi il tuo nome: lo vedono gli altri quando modificate insieme.';
  if (!String(f.device || '').trim())
    errors.device = 'Scrivi un nome per questo dispositivo, ad esempio «Tablet sala».';
  if (!validPin(String(f.pin || '').trim())) errors.pin = 'Il codice è di 6 cifre.';
  return errors;
}

/** Campi ripuliti, con l'indirizzo completo del server. */
export function cleanFields(f) {
  return {
    device: String(f.device || '').trim(),
    name: String(f.name || '').trim(),
    server: normalizeBase(f.server),
    pin: String(f.pin || '').trim(),
  };
}

/** Spiegazione di un errore del server per chi sta configurando. */
export function explain(e) {
  if (!e || e.status === 0) {
    return 'Il server non risponde. Controlla l’IP e che Tailscale sia attivo su questo dispositivo.';
  }
  if (e.status === 401) return 'Codice sbagliato: è quello scelto durante l’installazione del server.';
  return e.message;
}

/**
 * Verifica che all'indirizzo risponda il server del simulatore e che il
 * codice sia giusto. Restituisce '' se va bene, altrimenti cosa non va.
 */
export async function verify(fields, fetchFn) {
  const api = serverApi(fields.server, fields.pin, fetchFn);
  try {
    const ping = await api.ping();
    if (ping.app !== 'sale-pranzo')
      return 'A quell’indirizzo risponde un altro programma, non il server del simulatore.';
    if (!(ping.format >= DATA_FORMAT)) return SERVER_OLD;
    await api.auth();
    return '';
  } catch (e) {
    return explain(e);
  }
}
