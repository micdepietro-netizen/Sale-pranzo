// Stato del collegamento al server, condiviso dai moduli della pagina.
export const live = {
  /** Collegamento: server, name, device, pin, client. */
  config: null,
  /** Richieste al server, quando collegati. */
  api: null,
  /** Serata aperta in modifica condivisa. */
  session: null,
  /** Updates of the server, when connected. */
  updates: null,
  /** Canale degli aggiornamenti. */
  events: null,
  connected: false,
  /** Serate sul server. */
  list: [],
  /** Dispositivi collegati (compreso questo). */
  people: [],
  /** Ultimo messaggio di stato da mostrare. */
  message: '',
  /** Ridisegna il riquadro del server e le serate. Impostata da main. */
  render: () => {},
};

/** È aperta una serata in modifica condivisa. */
export const sharing = () => !!(live.session && live.session.open);

/** Altri dispositivi sulla stessa serata, con il tavolo selezionato. */
export function othersOnEvening() {
  if (!sharing()) return [];
  return live.people.filter((p) => p.client !== live.config.client && p.serata === live.session.name);
}
