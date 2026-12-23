// Una serata aperta in modifica condivisa.
//
// Il server è l'arbitro: numera le modifiche (seq) e le inoltra a tutti nello
// stesso ordine. Il dispositivo tiene lo stato confermato dal server e, sopra,
// le proprie modifiche non ancora confermate (in attesa). Quello che si vede è
// lo stato confermato con sopra quelle in attesa. Se manca una modifica nella
// numerazione, o il canale si è interrotto, rilegge la serata dal server.
//
// Connected, the last change to reach the server wins. After a silence (stale)
// nothing is sent before the server has been read again: what someone else
// changed meanwhile is not overwritten (see merge.js).
import { normalizeBase } from './api.js';
import { applyOps, diff, normalizeDoc, touched } from './doc.js';
import { reconcile } from './merge.js';

/** Attesa massima tra due tentativi di invio, in millisecondi. */
export const MAX_RETRY_MS = 10000;

/** A server as kept records name it: its address alone. */
export const serverKey = (address) => normalizeBase(String(address || '').replace(/[?#].*$/, ''));

/** An op as the server takes it. */
const bare = ({ k, id, v }) => ({ k, ...(id !== undefined && { id }), v });

/** The value an op replaces. */
function replaced(view, { k, id }) {
  if (k === 't' || k === 'r') return view[k][id] ?? null;
  return view[k];
}

/** Changes not accepted, as they were kept: one batch. */
const held = (ops, n = 1) => (ops.length ? [{ ops, n, sent: false, ack: null }] : []);

export class Session {
  /**
   * @param {object} o
   * @param {object} o.api        richieste al server: get, put, ops
   * @param {string} o.client     identificativo di questo dispositivo
   * @param {string} [o.sender]   of this tab: what comes back under it is its own
   * @param {string} o.by         nome di chi modifica
   * @param {(view: object, what: ReturnType<typeof touched> | null) => void} o.onChange
   *        lo stato da mostrare è cambiato per merito di altri; what=null: tutto
   * @param {(status: string, detail?: string) => void} [o.onStatus]
   * @param {(conflicts: object[], about: {name: string, by: string, before: object, theirs: object}) => void} [o.onConflicts]
   *        changes not sent because someone else changed the same thing
   * @param {(fn: () => void, ms: number) => unknown} [o.later] per i nuovi tentativi
   * @param {{write: Function, take: Function, holds?: Function}} [o.store] keeps
   *        on the device the changes not yet accepted. No function may fail.
   * @param {string} [o.server] whose changes are kept, when there is no api
   */
  constructor({
    api,
    client,
    sender = client,
    by,
    onChange,
    onStatus = () => {},
    onConflicts = () => {},
    later = (fn, ms) => setTimeout(fn, ms),
    store,
    server,
  }) {
    Object.assign(this, { api, client, sender, by, onChange, onStatus, onConflicts, later, store });
    this.server = serverKey(server || api?.base);
    this.name = null;
    this.confirmed = null;
    this.seq = 0;
    this.pending = [];
    this.sending = false;
    this.stale = false;
    this.retrying = false;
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
    // Of the evening left behind, only what waits is worth keeping.
    if (this.open && this.name !== name && !this.unsent) this.store?.write(null, this.server, this.name);
    this.name = name;
    this.confirmed = normalizeDoc(serata.doc);
    this.seq = serata.seq;
    this.pending = [];
    this.stale = false;
    this.onStatus('open', name);
  }

  /** Records the base and the changes not yet accepted. */
  #keep() {
    if (!this.store || !this.open) return;
    const accepted = this.pending.filter((b) => b.ack !== null);
    const waiting = this.pending.filter((b) => b.ack === null);
    this.store.write({
      server: this.server,
      name: this.name,
      base: accepted.reduce((d, b) => applyOps(d, b.ops), this.confirmed),
      ops: waiting.flatMap((b) => b.ops),
      n: waiting.reduce((n, b) => n + b.n, 0),
    });
  }

  /**
   * Another tab took the record, thinking this one closed: it may have sent the
   * changes already, and others may have changed things since.
   */
  #checkTaken() {
    if (this.unsent && this.store?.holds && !this.store.holds(this.server, this.name)) this.hold();
  }

  /** The server may have moved on: read it before sending anything. */
  hold() {
    this.stale = true;
  }

  /**
   * Takes up, without a server, what was kept for an evening: the changes made
   * from now on are recorded, and sent by the session that opens it.
   */
  restore({ name, base, ops, n }) {
    this.name = name;
    this.confirmed = normalizeDoc(base);
    this.seq = 0;
    this.pending = held(ops, n);
    this.stale = true;
  }

  /**
   * Keeps of the waiting changes what does not overwrite others, on top of the
   * evening just read.
   */
  #rebase(serata) {
    const before = this.view();
    const waiting = this.pending.filter((b) => b.ack === null);
    // Accepted after the evening was read: the server has them too.
    const since = this.pending.filter((b) => b.ack !== null && b.ack > serata.seq);
    const theirs = since.reduce((d, b) => applyOps(d, b.ops), normalizeDoc(serata.doc));
    const { ops, conflicts } = reconcile(
      theirs,
      waiting.flatMap((b) => b.ops),
    );
    this.confirmed = normalizeDoc(serata.doc);
    this.seq = serata.seq;
    const n = waiting.reduce((total, b) => total + b.n, 0);
    this.pending = [...since, ...held(ops, Math.min(n, ops.length))];
    this.stale = false;
    this.#keep();
    if (conflicts.length) this.onConflicts(conflicts, { name: this.name, by: serata.by || '', before, theirs });
  }

  /**
   * Apre una serata del server. Restituisce lo stato da mostrare. The changes
   * kept for it on this device go on top, and are sent. Returns null, leaving
   * things as they are, when wanted() is false once the server has answered.
   */
  async openSerata(name, wanted = () => true) {
    let serata;
    try {
      serata = await this.api.get(name);
    } catch (e) {
      if (e && e.status === 404) {
        const kept = await this.store?.take(name, this.server);
        this.store?.write(null, this.server, name);
        // Deleted while its changes were waiting: they stay on this device.
        if (kept?.ops.length) this.onStatus('gone', name);
      }
      throw e;
    }
    const kept = await this.store?.take(name, this.server);
    if (!wanted()) return null;
    if (kept?.ops.length) {
      this.#bind(name, { doc: kept.base, seq: serata.seq });
      this.pending = held(kept.ops, kept.n);
      this.#rebase(serata);
    } else {
      this.#bind(name, serata);
      this.#keep();
    }
    this.#flush();
    return this.view();
  }

  /**
   * Sends what was kept for an evening that is not the one on screen, and lets
   * it go. What cannot be sent stays kept.
   */
  async deliver(kept) {
    this.restore(kept);
    this.#keep();
    await this.#flush();
    if (!this.open) return;
    if (this.unsent) this.close();
    else this.discard();
  }

  /**
   * Salva doc come serata name (sostituendola, o lasciandola com'è con keep)
   * e la apre. Restituisce lo stato da mostrare: con keep e serata già
   * esistente è quello del server.
   */
  async saveAs(name, doc, keep = false) {
    const r = await this.api.put({ name, by: this.by, client: this.sender, doc, keep });
    if (r.kept) return this.openSerata(name);
    // Replaced for everyone: what waited for it has no meaning any more.
    this.store?.write(null, this.server, name);
    this.#bind(name, { doc, seq: r.seq });
    this.#keep();
    return this.view();
  }

  /** Chiude la serata: what waits stays kept, to be sent later. */
  close() {
    if (this.open && !this.unsent) this.store?.write(null, this.server, this.name);
    this.name = null;
    this.confirmed = null;
    this.pending = [];
    this.onStatus('closed');
  }

  /** Closes the evening and drops what waits for it. */
  discard() {
    this.pending = [];
    this.close();
  }

  /**
   * Il dispositivo ha cambiato la pianta: manda al server le differenze.
   * Restituisce le modifiche trovate.
   */
  change(doc) {
    if (!this.open) return [];
    const view = this.view();
    const ops = diff(view, doc);
    if (ops.length) {
      this.#checkTaken();
      this.pending.push({ ops: ops.map((o) => ({ ...o, w: replaced(view, o) })), n: 1, sent: false, ack: null });
      this.#keep();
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

  /** A request failed: to be tried again, reading the server first. */
  #failed(e, name) {
    if (e && e.status === 404) {
      this.onStatus('gone', name);
      this.discard();
      return;
    }
    this.hold();
    this.onStatus('offline', e && e.message);
    if (this.retrying) return;
    this.retrying = true;
    // Nuovo tentativo solo dopo l'attesa, che cresce a ogni errore.
    this.later(() => {
      this.retrying = false;
      return this.#flush();
    }, this.retryMs);
    this.retryMs = Math.min(MAX_RETRY_MS, this.retryMs * 2);
  }

  async #flush() {
    if (this.sending || !this.open || !this.api) return;
    this.#checkTaken();
    if (!this.pending.some((b) => !b.sent)) return;
    const name = this.name;
    this.sending = true;
    if (this.stale) {
      let serata;
      try {
        serata = await this.api.get(name);
      } catch (e) {
        this.sending = false;
        return this.name === name ? this.#failed(e, name) : this.#flush();
      }
      this.sending = false;
      if (this.name !== name) return this.#flush();
      this.#rebase(serata);
      this.onChange(this.view(), null);
      if (this.unsent) return this.#flush();
      this.retryMs = 500;
      this.onStatus('saved');
      return;
    }
    // Le modifiche accumulate partono insieme: il server le applica in ordine.
    const queued = this.pending.filter((b) => !b.sent);
    const batch = queued.length === 1 ? queued[0] : this.#merge(queued);
    batch.sent = true;
    // What the server can show of this request: the last value of each thing.
    const last = new Map(batch.ops.map((o) => [`${o.k}:${o.id}`, o]));
    for (const o of last.values()) o.s = true;
    this.#keep();
    let r;
    try {
      r = await this.api.ops({ name, client: this.sender, by: this.by, ops: batch.ops.map(bare) });
    } catch (e) {
      this.sending = false;
      batch.sent = false;
      // Of an evening left meanwhile: its record is sent later.
      return this.name === name ? this.#failed(e, name) : this.#flush();
    }
    this.sending = false;
    batch.ack = r.seq;
    if (this.name === name) {
      this.#checkTaken();
      // Già compresa nello stato confermato (riletto dal server nel frattempo).
      if (r.seq <= this.seq) this.#drop(batch);
      this.#keep();
    }
    this.retryMs = 500;
    this.onStatus('saved');
    return this.#flush();
  }

  #merge(batches) {
    const merged = {
      ops: batches.flatMap((b) => b.ops),
      n: batches.reduce((n, b) => n + b.n, 0),
      sent: false,
      ack: null,
    };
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
      if (e && e.status === 404 && this.name === name) {
        this.onStatus('gone', name);
        this.discard();
      }
      return;
    }
    if (this.name !== name) return;
    this.pending = this.pending.filter((b) => !(b.ack !== null && b.ack <= s.seq));
    // What is being sent is checked, if need be, once its answer is known.
    if (this.stale && this.unsent && !this.sending) {
      this.#rebase(s);
    } else {
      this.confirmed = normalizeDoc(s.doc);
      this.seq = s.seq;
      if (!this.unsent) this.stale = false;
      this.#keep();
    }
    this.onChange(this.view(), null);
    this.#flush();
  }

  /** Il canale degli aggiornamenti si è (ri)aperto: qualcosa può essere andato perso. */
  reconnected() {
    this.hold();
    return this.unsent && !this.sending ? this.#flush() : this.resync();
  }

  /** Un messaggio dal canale degli aggiornamenti. */
  receive(msg) {
    if (!this.open || msg.name !== this.name) return;
    if (msg.type === 'deleted') {
      this.onStatus('gone', this.name);
      this.discard();
      return;
    }
    if (msg.type === 'replace') {
      if (msg.from !== this.sender) this.resync();
      return;
    }
    if (msg.type !== 'ops') return;
    const own = msg.from === this.sender;
    if (msg.seq <= this.seq) {
      // Già compresa nello stato confermato: se è nostra, non è più in attesa.
      if (own) {
        this.#drop(this.#ownBatch(msg));
        this.#keep();
      }
      return;
    }
    if (msg.seq !== this.seq + 1) {
      this.resync();
      return;
    }
    this.seq = msg.seq;
    this.confirmed = applyOps(this.confirmed, msg.ops);
    if (own) this.#drop(this.#ownBatch(msg));
    this.#keep();
    if (own) return;
    this.onChange(this.view(), touched(msg.ops));
  }

  /** La modifica inviata che il server ha numerato seq, even if its answer was lost. */
  #ownBatch({ seq, ops }) {
    const text = JSON.stringify(ops.map(bare));
    return (
      this.pending.find((b) => b.ack === seq) ||
      this.pending.find((b) => b.sent && b.ack === null) ||
      this.pending.find((b) => b.ack === null && JSON.stringify(b.ops.map(bare)) === text)
    );
  }

  #drop(batch) {
    const i = this.pending.indexOf(batch);
    if (i >= 0) this.pending.splice(i, 1);
  }
}
