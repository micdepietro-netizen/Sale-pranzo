// Una serata aperta in modifica condivisa.
//
// Il server è l'arbitro: numera le modifiche (seq) e le inoltra a tutti nello
// stesso ordine. Il dispositivo tiene lo stato confermato dal server e, sopra,
// le proprie modifiche non ancora confermate (in attesa). Quello che si vede è
// lo stato confermato con sopra quelle in attesa. Se manca una modifica nella
// numerazione, o il canale si è interrotto, rilegge la serata dal server.
import { applyOps, diff, normalizeDoc, touched } from './doc.js';

/** Attesa massima tra due tentativi di invio, in millisecondi. */
export const MAX_RETRY_MS = 10000;

export class Session {
  /**
   * @param {object} o
   * @param {object} o.api        richieste al server: get, put, ops
   * @param {string} o.client     identificativo di questo dispositivo
   * @param {string} o.by         nome di chi modifica
   * @param {(view: object, what: ReturnType<typeof touched> | null) => void} o.onChange
   *        lo stato da mostrare è cambiato per merito di altri; what=null: tutto
   * @param {(status: string, detail?: string) => void} [o.onStatus]
   * @param {(fn: () => void, ms: number) => unknown} [o.later] per i nuovi tentativi
   */
  constructor({ api, client, by, onChange, onStatus = () => {}, later = (fn, ms) => setTimeout(fn, ms) }) {
    Object.assign(this, { api, client, by, onChange, onStatus, later });
    this.name = null;
    this.confirmed = null;
    this.seq = 0;
    this.pending = [];
    this.sending = false;
    this.retryMs = 500;
  }

  get open() {
    return this.name !== null;
  }

  /** Stato da mostrare: confermato più le modifiche in attesa. */
  view() {
    return this.pending.reduce((d, b) => applyOps(d, b.ops), this.confirmed);
  }

  #bind(name, serata) {
    this.name = name;
    this.confirmed = normalizeDoc(serata.doc);
    this.seq = serata.seq;
    this.pending = [];
    this.onStatus('open', name);
  }

  /** Apre una serata del server. Restituisce lo stato da mostrare. */
  async openSerata(name) {
    this.#bind(name, await this.api.get(name));
    return this.view();
  }

  /**
   * Salva doc come serata name (sostituendola, o lasciandola com'è con keep)
   * e la apre. Restituisce lo stato da mostrare: con keep e serata già
   * esistente è quello del server.
   */
  async saveAs(name, doc, keep = false) {
    const r = await this.api.put({ name, by: this.by, client: this.client, doc, keep });
    if (r.kept) return this.openSerata(name);
    this.#bind(name, { doc, seq: r.seq });
    return this.view();
  }

  /** Chiude la serata: le modifiche non sono più condivise. */
  close() {
    this.name = null;
    this.confirmed = null;
    this.pending = [];
    this.onStatus('closed');
  }

  /**
   * Il dispositivo ha cambiato la pianta: manda al server le differenze.
   * Restituisce le modifiche trovate.
   */
  change(doc) {
    if (!this.open) return [];
    const ops = diff(this.view(), doc);
    if (ops.length) {
      this.pending.push({ ops, sent: false, ack: null });
      this.#flush();
    }
    return ops;
  }

  /** Some change has not reached the server: leaving the page would lose it. */
  get unsent() {
    return this.pending.some((b) => b.ack === null);
  }

  /** Modifiche in attesa di conferma. */
  get waiting() {
    return this.pending.length;
  }

  async #flush() {
    if (this.sending || !this.open) return;
    const queued = this.pending.filter((b) => !b.sent);
    if (!queued.length) return;
    // Le modifiche accumulate partono insieme: il server le applica in ordine.
    const batch = queued.length === 1 ? queued[0] : this.#merge(queued);
    batch.sent = true;
    this.sending = true;
    const name = this.name;
    let r;
    try {
      r = await this.api.ops({ name, client: this.client, by: this.by, ops: batch.ops });
    } catch (e) {
      this.sending = false;
      batch.sent = false;
      if (e && e.status === 404) {
        this.onStatus('gone', name);
        this.close();
        return;
      }
      // Nuovo tentativo solo dopo l'attesa, che cresce a ogni errore.
      this.onStatus('offline', e && e.message);
      this.later(() => this.#flush(), this.retryMs);
      this.retryMs = Math.min(MAX_RETRY_MS, this.retryMs * 2);
      return;
    }
    this.sending = false;
    batch.ack = r.seq;
    // Già compresa nello stato confermato (riletto dal server nel frattempo).
    if (r.seq <= this.seq) this.#drop(batch);
    this.retryMs = 500;
    this.onStatus('saved');
    if (this.name === name) this.#flush();
  }

  #merge(batches) {
    const merged = { ops: batches.flatMap((b) => b.ops), sent: false, ack: null };
    const first = this.pending.indexOf(batches[0]);
    this.pending = this.pending.filter((b) => !batches.includes(b));
    this.pending.splice(first, 0, merged);
    return merged;
  }

  /** Rilegge la serata dal server, tenendo le modifiche non ancora confermate. */
  async resync() {
    if (!this.open) return;
    const name = this.name;
    let s;
    try {
      s = await this.api.get(name);
    } catch (e) {
      if (e && e.status === 404) {
        this.onStatus('gone', name);
        this.close();
      }
      return;
    }
    if (this.name !== name) return;
    this.confirmed = normalizeDoc(s.doc);
    this.seq = s.seq;
    this.pending = this.pending.filter((b) => !(b.ack !== null && b.ack <= s.seq));
    this.onChange(this.view(), null);
    this.#flush();
  }

  /** Il canale degli aggiornamenti si è (ri)aperto: qualcosa può essere andato perso. */
  reconnected() {
    this.pending.forEach((b) => b.ack === null && (b.sent = false));
    return this.resync();
  }

  /** Un messaggio dal canale degli aggiornamenti. */
  receive(msg) {
    if (!this.open || msg.name !== this.name) return;
    if (msg.type === 'deleted') {
      this.onStatus('gone', this.name);
      this.close();
      return;
    }
    if (msg.type === 'replace') {
      if (msg.from !== this.client) this.resync();
      return;
    }
    if (msg.type !== 'ops') return;
    const own = msg.from === this.client;
    if (msg.seq <= this.seq) {
      // Già compresa nello stato confermato: se è nostra, non è più in attesa.
      if (own) this.#drop(this.#ownBatch(msg.seq));
      return;
    }
    if (msg.seq !== this.seq + 1) {
      this.resync();
      return;
    }
    this.seq = msg.seq;
    this.confirmed = applyOps(this.confirmed, msg.ops);
    if (own) {
      this.#drop(this.#ownBatch(msg.seq));
      return;
    }
    this.onChange(this.view(), touched(msg.ops));
  }

  /** La modifica inviata che il server ha numerato seq. */
  #ownBatch(seq) {
    return this.pending.find((b) => b.ack === seq) || this.pending.find((b) => b.sent && b.ack === null);
  }

  #drop(batch) {
    const i = this.pending.indexOf(batch);
    if (i >= 0) this.pending.splice(i, 1);
  }
}
