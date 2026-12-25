// Stato del collegamento al server, condiviso dai moduli della pagina.
import { SERVER_OLD } from '../../sync/api.js';
export const live = {
  /** Collegamento: server, name, device, pin, client. */
  config: null,
  /** Richieste al server, quando collegati. */
  api: null,
  /** Serata aperta in modifica condivisa. */
  session: null,
  /** Updates of the server, when connected. */
  updates: null,
  /** How the count and the results of the updates reach the screen. Set by UpdatesCard.jsx. */
  updatesUI: null,
  /** Canale degli aggiornamenti. */
  events: null,
  connected: false,
  /** The server was lost, or did not answer at the start. */
  lost: false,
  /** The server speaks an older format than this page. */
  serverOld: false,
  /** Records, with no server, the changes to the evening shared last. */
  offline: null,
  /** Serate sul server. */
  list: [],
  /** Dispositivi collegati (compreso questo). */
  people: [],
  /** Ultimo messaggio di stato da mostrare. */
  message: '',
  /** Redraws what shows the connection. Set by connection.js. */
  render: () => {},
};

/** È aperta una serata in modifica condivisa. */
export const sharing = () => !!(live.session && live.session.open);

/** The server answers: only then is it known who else is there. */
export const reachable = () => live.connected && !live.lost;

/** Altri dispositivi sulla stessa serata, con il tavolo selezionato. */
export function othersOnEvening() {
  if (!sharing() || !reachable()) return [];
  return live.people.filter((p) => p.client !== live.config.client && p.serata === live.session.name);
}

/** The Android app is showing the copy of the page it carries, not the server's. */
export const usingCopy = () => !!live.config?.fromApp && globalThis.location?.protocol === 'file:';

/** The short line of the capsule of Pianta, '' when all is well. */
export function connectionNote() {
  if (live.serverOld) return 'Il server è da aggiornare';
  if (live.lost) return 'Non collegato, invio dopo';
  return usingCopy() ? 'In uso la copia dell’app' : '';
}

/** The state of the connection: 'collegato', or what there is to say. */
export function statusText() {
  if (live.serverOld) return SERVER_OLD;
  if (live.message) return live.message;
  if (!live.api) return 'Non collegato: la pianta e le serate restano su questo dispositivo.';
  return live.connected ? 'collegato' : 'Collegamento al server in corso…';
}
