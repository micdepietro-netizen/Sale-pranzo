// Una serata aperta in modifica condivisa.
//
// Il server è l'arbitro: numera le modifiche (seq) e le inoltra a tutti nello
// stesso ordine. Il dispositivo tiene lo stato confermato dal server e, sopra,
// le proprie modifiche non ancora confermate (in attesa). Quello che si vede è
// lo stato confermato con sopra quelle in attesa. Se manca una modifica nella
// numerazione, o il canale si è interrotto, rilegge la serata dal server.
//
// Connected, the last change to reach the server wins. After a silence (stale),
// and for as long as the update channel is not listening, nothing is sent
// before the server has been read again: what someone else changed meanwhile is
// not overwritten (see merge.js). The same holds for what waits to be sent when
// the message of someone else arrives.
import { plain } from '../tables/sides.js';
import { normalizeBase } from './api.js';
import { applyOps, canonical, diff, normalizeDoc, touched } from './doc.js';
import { bySetting, outgoing } from './settings.js';
import { changedGroups, overwritten, reconcile, replacing, takenBack, thing } from './merge.js';

/** Attesa massima tra due tentativi di invio, in millisecondi. */
export const MAX_RETRY_MS = 10000;

/**
 * A server that crashes loses what it accepted just before. What was accepted
 * this long before the silence is sent again if the server no longer has it.
 */
const RECENT_MS = 5000;

/** A server as kept records name it: its address alone. */
export const serverKey = (address) => normalizeBase(String(address || '').replace(/[?#].*$/, ''));

/** An op as the server takes it. */
const bare = ({ k, id, v }) => ({ k, ...(id !== undefined && { id }), v });

/** The value an op replaces. */
function replaced(view, { k, id }) {
  if (id !== undefined) return view[k][id] ?? null;
  return view[k];
}

/** Changes not accepted: one batch. closed: nothing more is merged into it. */
const held = (ops, n = 1, closed = false) => (ops.length ? [{ ops, n, closed, sent: false, ack: null }] : []);

const unsentYet = (b) => !b.sent && b.ack === null;
const opsOf = (batches) => batches.flatMap((b) => b.ops);
const actions = (batches) => batches.reduce((total, b) => total + b.n, 0);

/** A seat in a group that is not there is given back: the ops that do it. */
const freed = (doc) =>
  Object.entries(doc.t)
    .filter(([, t]) => t.p != null && !doc.r[t.p])
    .map(([id, t]) => {
      const v = { ...plain(t), p: null };
      delete v.pp;
      return { k: 't', id, v, w: t, f: true, mend: true };
    });

/** What of a conflict concerns only what the page sends by itself. */
function told(conflicts, ops) {
  const own = new Set(ops.filter((o) => !o.f).map(thing));
  const itself = new Set(
    ops
      .filter((o) => o.f)
      .map(thing)
      .filter((key) => !own.has(key)),
  );
  return conflicts.filter((c) => c.freed || !itself.has(thing(c)));
}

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
   * @param {(things: object[], about: {name: string, doc: object}) => void} [o.onUnsure]
   *        changes sent that may have written over someone else's
   * @param {(fn: () => void, ms: number) => unknown} [o.later] per i nuovi tentativi
   * @param {{write: Function, take: Function, holds?: Function}} [o.store] keeps
   *        on the device the changes not yet accepted. No function may fail.
   * @param {() => boolean} [o.listening] whether the update channel is bringing
   *        what the others do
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
    onUnsure = () => {},
    later = (fn, ms) => setTimeout(fn, ms),
    store,
    server,
    listening = () => true,
  }) {
    Object.assign(this, { api, client, sender, by, onChange, onStatus, onConflicts, onUnsure });
    Object.assign(this, { later, store, listening });
    this.server = serverKey(server || api?.base);
    this.name = null;
    this.confirmed = null;
    this.seq = 0;
    this.pending = [];
    /** The settings the screen held at the last change. */
    this.seen = null;
    /** Requests with no answer: the server may still take them. */
    this.lost = [];
    /** Requests accepted a moment ago, for a server that loses them. */
    this.recent = [];
    this.silentAt = 0;
    this.sending = false;
    /** What the request being sent, or checked, was sent on: see #follow. */
    this.asked = null;
    /** A request has failed and the server has not answered since. */
    this.failing = false;
    this.stale = false;
    /** Grows at every hold: a read asked before it does not clear stale. */
    this.holds = 0;
    /** Grows with what arrives while stale under a number already seen. */
    this.missed = 0;
    /** The evenings being opened, one entry for each request: {name, holds, missed}. */
    this.opening = new Set();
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

  #bind(name, serata, was) {
    // Read before something that has arrived meanwhile.
    if (this.name === name && serata.seq < this.seq) was.missed = true;
    // Of the evening left behind, only what waits is worth keeping.
    if (this.open && this.name !== name && !this.unsent) this.store?.write(null, this.server, this.name);
    if (this.name !== name) {
      this.lost = [];
      this.recent = [];
    }
    this.name = name;
    this.confirmed = normalizeDoc(serata.doc);
    this.seq = serata.seq;
    this.pending = [];
    this.seen = null;
    this.stale = false;
    this.onStatus('open', name);
  }

  /**
   * The view with what the screen held, so that only the settings that others
   * changed are written on it (see apply.js).
   */
  #toShow() {
    return { ...this.view(), was: this.seen };
  }

  /** Shows what others did. */
  #show(what) {
    this.onChange(this.#toShow(), what);
  }

  /** What happens while an evening is being opened is only noted. */
  #expect(name) {
    const was = { name, holds: this.holds, missed: false };
    this.opening.add(was);
    return was;
  }

  /**
   * Sends what waits for the evening just opened; reads it again if something
   * of it, or of the channel, changed while it was being opened.
   */
  #catchUp(was) {
    this.opening.delete(was);
    const old = was.missed || this.holds !== was.holds;
    if (old) this.hold();
    this.#flush();
    if (old) this.resync();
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
      ops: opsOf(waiting),
      n: actions(waiting),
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
    if (!this.stale) this.silentAt = Date.now();
    this.stale = true;
    this.holds++;
  }

  /** Whether the server must be read before anything is sent to it. */
  get #behind() {
    return this.stale || !this.listening();
  }

  /**
   * Takes up, without a server, what was kept for an evening: the changes made
   * from now on are recorded, and sent by the session that opens it.
   */
  restore({ name, base, ops, n }) {
    this.name = name;
    this.confirmed = normalizeDoc(base);
    this.seq = 0;
    this.pending = held(bySetting(ops), n, true);
    // Recorded from the screen as it is: what it holds now is what it held.
    this.seen = this.view().m;
    this.hold();
  }

  /**
   * Takes over what closed tabs left waiting for this evening, before what has
   * not left yet. False when there was nothing.
   */
  async adopt() {
    const { name } = this;
    const left = await this.store?.left?.(name, this.server);
    if (!left?.ops.length || this.name !== name) return false;
    this.hold();
    this.#queue(held(bySetting(left.ops), left.n, true));
    this.#keep();
    left.drop();
    // Shown at once, or the next change made here would take it back.
    this.#show(null);
    this.#flush();
    return true;
  }

  /** Keeps for a moment what the server has said it took, under number seq. */
  #accepted({ ops, n }, seq) {
    const now = Date.now();
    if (!this.stale) this.recent = this.recent.filter((b) => b.at >= now - RECENT_MS);
    if (!this.recent.some((b) => b.ack === seq)) {
      this.recent.push({ ops: ops.filter((o) => !o.mend), n, ack: seq, at: now });
    }
  }

  /** Puts batches before what has not left yet. */
  #queue(batches) {
    const i = this.pending.findIndex(unsentYet);
    this.pending.splice(i < 0 ? this.pending.length : i, 0, ...batches);
  }

  /** The newest number of the evening this page has been told of. */
  #top() {
    return Math.max(this.seq, ...this.pending.map((b) => b.ack ?? 0), ...this.recent.map((b) => b.ack));
  }

  /**
   * A read older than what the server had said it has: it lost changes. Takes
   * them out of what was accepted and returns, to be compared and sent again,
   * those of this page.
   */
  #gone(serata, top) {
    if (serata.seq >= top) return [];
    const lost = this.recent.filter((b) => b.ack > serata.seq && b.at >= this.silentAt - RECENT_MS);
    this.recent = this.recent.filter((b) => b.ack <= serata.seq);
    this.pending = this.pending.filter((b) => !(b.ack > serata.seq));
    this.seq = Math.min(this.seq, serata.seq);
    return held(opsOf(lost), actions(lost), true);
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
    const mine = opsOf(waiting).filter((o) => !o.mend);
    const { ops, conflicts } = reconcile(theirs, mine);
    this.confirmed = normalizeDoc(serata.doc);
    this.seq = serata.seq;
    this.pending = [...since, ...held(ops, Math.min(actions(waiting), ops.length))];
    this.stale = false;
    this.#keep();
    this.#tell(told(conflicts, mine), { by: serata.by || '', before, theirs });
  }

  #tell(conflicts, about) {
    if (!conflicts.length) return;
    this.#dealt(conflicts);
    this.onConflicts(conflicts, { name: this.name, ...about });
  }

  /**
   * These things were dealt with again, on the evening as it was at seq: what a
   * request given up carried of them no longer counts if it lands after that.
   */
  #dealt(ops, seq = this.seq) {
    for (const { done } of this.lost) for (const o of ops) done.set(thing(o), Math.max(seq, done.get(thing(o)) ?? 0));
  }

  /** Requests sent that the server takes after the message numbered seq. */
  #flying(seq) {
    return this.pending.filter((b) => b.sent && (b.ack ?? b.heard ?? Infinity) > seq);
  }

  /**
   * Each request without a message of its own yet keeps the evening as the
   * messages have left it since it was sent, also when a read has gone past
   * them: from that it is known what it was applied on. Advances them with msg
   * and returns what they had before it.
   */
  #follow(msg) {
    const before = new Map();
    for (const { at } of [...this.pending, ...this.lost, { at: this.asked }]) {
      if (!at || before.has(at) || msg.seq !== at.seq + 1) continue;
      before.set(at, at.doc);
      at.steps.set(msg.seq, at.doc);
      if (msg.from === this.sender) at.own.add(msg.seq);
      at.seq = msg.seq;
      at.doc = applyOps(at.doc, msg.ops);
    }
    return before;
  }

  /** This page's change numbered seq that the server has said it took. */
  #mine(seq) {
    return this.recent.find((b) => b.ack === seq) ?? this.pending.find((b) => b.ack === seq);
  }

  /** Whether someone else's change went in between the sending and number seq. */
  #passed({ sent, own }, seq) {
    for (let n = sent + 1; n < seq; n++) if (!own.has(n) && !this.#mine(n)) return true;
    return false;
  }

  /** What the request numbered seq was applied on, or null when not all of it was heard. */
  #before(at, seq) {
    if (at.seq >= seq) return at.steps.get(seq) ?? null;
    let { doc } = at;
    for (let n = at.seq + 1; n < seq; n++) {
      const own = this.#mine(n);
      if (!own) return null;
      doc = applyOps(doc, own.ops);
    }
    return doc;
  }

  /**
   * The answer to a request shows that it was applied over changes this page had
   * not taken into account. Reads the evening, and puts back once what of others
   * the request wrote over without anyone here meaning to; says so when what
   * was there before has not been heard. A repair is never repaired.
   */
  async #repair({ ops, at }, seq) {
    const { name } = this;
    await this.resync();
    if (this.name !== name) return;
    const before = this.#before(at, seq);
    const { back, unsure } = before ? overwritten(before, ops) : { back: [], unsure: replacing(ops) };
    if (unsure.length) this.onUnsure(unsure, { name, doc: this.view() });
    // Only where it is still as this page wrote it.
    const still = reconcile(this.view(), back).ops;
    this.#queue(held(still, 0, true));
    // What waits was made without knowing of the others: compared before it goes.
    if (!this.unsent) return;
    this.hold();
    this.#keep();
    if (still.length) this.#show(touched(still));
  }

  /** Someone else's change has arrived: what waits is compared before it goes. */
  #theirs({ from, ops }, view) {
    const flying = opsOf(this.#flying(this.seq));
    const queued = this.pending.filter(unsentYet);
    let next = queued;
    const theirs = applyOps(this.confirmed, flying);
    if (this.stale) {
      // The read that precedes any sending compares, but shows only where things
      // ended up: what the page puts back by itself goes once another writes it.
      const back = opsOf(queued).filter((o) => o.f && !o.mend);
      const refused = new Set(reconcile(theirs, back).conflicts.map(thing));
      next = queued
        .map((b) => ({ ...b, ops: b.ops.filter((o) => !(o.f && !o.mend && refused.has(thing(o)))) }))
        .filter((b) => b.ops.length);
    } else if (queued.length) {
      const mine = opsOf(queued).filter((o) => !o.mend);
      const result = reconcile(theirs, mine);
      next = held(result.ops, Math.min(actions(queued), result.ops.length));
      this.#tell(told(result.conflicts, mine), { from, by: '', before: view, theirs });
    }
    this.pending = [...this.pending.filter((b) => !queued.includes(b)), ...next];
    return [...ops, ...opsOf(queued)];
  }

  /**
   * A request given up turns out to have been taken, on top of before. What of
   * it wrote over others since it was made is put back.
   */
  #landed(msg, followed, confirmed, view) {
    const text = canonical(msg.ops.map(bare));
    const i = this.lost.findIndex((r) => r.text === text);
    if (i < 0) return [];
    const [request] = this.lost.splice(i, 1);
    const before = followed.get(request.at) ?? confirmed;
    if (!before) return [];
    // Taken before it was last dealt with: that took it into account.
    const mine = request.ops.filter((o) => !(request.done.get(thing(o)) >= msg.seq));
    const things = new Set(request.ops.map(thing));
    // Still owed from another request: what this one landed on should have had it.
    const owes = (o) => o.f && !o.mend && things.has(thing(o));
    const owed = opsOf(this.pending.filter(unsentYet)).filter(owes);
    this.pending = this.pending
      .map((b) => (unsentYet(b) ? { ...b, ops: b.ops.filter((o) => !owes(o)) } : b))
      .filter((b) => b.ops.length);
    // Owed only where nothing has changed since it was worked out.
    const meant = applyOps(before, reconcile(before, owed).ops);
    const { ops, conflicts } = takenBack(before, mine, request.done, meant);
    // What flies or waits lands over it: nothing they build on is removed.
    const flying = new Set(opsOf(this.#flying(msg.seq)).map(thing));
    let back = ops.filter((o) => !flying.has(thing(o)));
    const waiting = new Set(opsOf(this.pending.filter(unsentYet)).map(thing));
    // A read has gone past it: only what nobody has touched since goes back.
    if (msg.seq < this.seq) back = reconcile(this.confirmed, back).ops;
    this.#queue(held(back, 0, true));
    // What waits was made without knowing of this: compared before it goes.
    if (back.length || [...things].some((key) => waiting.has(key))) this.hold();
    // Of what was not compared yet the person has heard nothing.
    this.#tell(
      conflicts.filter((c) => !request.done.has(thing(c))),
      { by: '', before: view, theirs: before },
    );
    return back;
  }

  /**
   * Apre una serata del server. Restituisce lo stato da mostrare. The changes
   * kept for it on this device go on top, and are sent. Returns null, leaving
   * things as they are, when wanted() is false once the server has answered.
   */
  async openSerata(name, wanted = () => true) {
    const was = this.#expect(name);
    const asked = Date.now();
    const top = this.name === name ? this.#top() : 0;
    let serata;
    try {
      serata = await this.api.get(name);
    } catch (e) {
      this.opening.delete(was);
      if (e && e.status === 404) {
        // Said at once: looking at the records takes a moment, and what is done
        // meanwhile is not for this evening.
        this.onStatus('missing', name);
        const kept = await this.store?.take(name, this.server);
        this.store?.write(null, this.server, name);
        // Deleted while its changes were waiting: they stay on this device.
        if (kept?.ops.length) this.onStatus('gone', name);
      }
      throw e;
    }
    const kept = await this.store?.take(name, this.server);
    if (!wanted()) {
      this.opening.delete(was);
      return null;
    }
    const gone = this.name === name ? this.#gone(serata, top) : [];
    if (kept?.ops.length || gone.length) {
      this.#bind(name, { doc: kept?.base ?? serata.doc, seq: serata.seq }, was);
      this.pending = [...gone, ...held(bySetting(kept?.ops ?? []), kept?.n, true)];
      // Something happened since this read, or a change was recorded after it
      // was asked: the one that follows compares.
      if (kept?.at > asked) was.missed = true;
      if (!was.missed && this.holds === was.holds) this.#rebase(serata);
    } else {
      this.#bind(name, serata, was);
      this.#keep();
    }
    this.#catchUp(was);
    return this.#toShow();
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
   * Salva doc come serata name (sostituendola) e la apre. Restituisce lo stato
   * da mostrare.
   */
  async saveAs(name, doc) {
    // The open evening is saved as it changes. Replacing it whole would take back
    // what others did meanwhile, and lose what is done here while it goes.
    if (this.name === name) {
      this.change(doc, true);
      return this.view();
    }
    const was = this.#expect(name);
    doc = applyOps(doc, freed(doc));
    const r = await this.api.put({ name, by: this.by, client: this.sender, doc });
    // Replaced for everyone: what waited for it has no meaning any more.
    this.store?.write(null, this.server, name);
    this.#bind(name, { doc, seq: r.seq }, was);
    this.#keep();
    this.#catchUp(was);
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
  change(doc, saved = false) {
    if (!this.open) return [];
    const view = this.view();
    // Settings the evening does not have yet go only with what a person does.
    const acting = saved || diff(view, { ...doc, m: view.m }).length > 0;
    const settings = outgoing(view.m, doc.m, this.seen, acting);
    this.seen = doc.m;
    const fill = settings.fill ? [{ k: 'mf', v: settings.fill, w: null, f: true, fill: true }] : [];
    const base = applyOps(view, fill);
    const ops = [...fill, ...diff(base, { ...doc, m: settings.m })];
    if (ops.length) {
      this.#checkTaken();
      const after = applyOps(view, ops);
      this.#add(
        ops.map((o) => {
          if (o.k === 'mf') return o;
          const w = replaced(base, o);
          const group = o.k === 't' && o.v?.p !== w?.p ? after.r[o.v?.p]?.n : undefined;
          return { ...o, w, ...(group && { g: group }) };
        }),
      );
      this.#keep();
      this.#flush();
    }
    return ops;
  }

  /**
   * One person's action. While nothing can leave, changes of the same thing
   * become one, made on the value of the first.
   */
  #add(ops) {
    const last = this.pending.at(-1);
    const merge = (this.stale || !this.api) && last && unsentYet(last) && !last.closed && !last.ops.some((o) => o.s);
    if (!merge) {
      this.pending.push(...held(ops));
      return;
    }
    last.n++;
    for (const op of ops) {
      const i = last.ops.findLastIndex((o) => thing(o) === thing(op));
      // An order without a group no longer says where that group had been put.
      if (i < 0 || (op.k === 'ro' && last.ops[i].v.some((id) => !op.v.includes(id)))) {
        last.ops.push(op);
        continue;
      }
      const one = { ...last.ops[i], v: op.v };
      const changed = changedGroups(last.ops[i]);
      // Changed and changed back is still a change of that thing.
      if (changed.length) one.c = changed;
      delete one.f;
      delete one.fill;
      delete one.mend;
      if (op.fill && last.ops[i].fill) Object.assign(one, { f: true, fill: true });
      // The group's name goes with the seat.
      if (op.v?.p !== last.ops[i].v?.p) {
        delete one.g;
        if (op.g) one.g = op.g;
      }
      // Where the server applies an addition, a removal or an order matters.
      if (op.k === 'ro' || one.v === null || last.ops[i].v === null) {
        last.ops.splice(i, 1);
        last.ops.push(one);
      } else last.ops[i] = one;
    }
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
    this.failing = true;
    this.hold();
    this.onStatus('offline', e && e.message);
    if (this.retrying) return;
    this.retrying = true;
    // Nuovo tentativo solo dopo l'attesa, che cresce a ogni errore.
    this.later(() => {
      this.retrying = false;
      if (this.unsent) return this.#flush();
      return this.stale ? this.resync() : undefined;
    }, this.retryMs);
    this.retryMs = Math.min(MAX_RETRY_MS, this.retryMs * 2);
  }

  async #flush() {
    if (this.sending || !this.open || !this.api) return;
    this.#checkTaken();
    if (!this.pending.some((b) => !b.sent)) return;
    const name = this.name;
    this.sending = true;
    if (this.#behind) {
      const { holds, seq } = this;
      const top = this.#top();
      let serata;
      try {
        serata = await this.api.get(name);
      } catch (e) {
        this.sending = false;
        return this.name === name ? this.#failed(e, name) : this.#flush();
      }
      // Older than what has arrived meanwhile: read again.
      if (this.name !== name || (this.seq !== seq && serata.seq < this.seq)) {
        this.sending = false;
        return this.#flush();
      }
      this.#queue(this.#gone(serata, top));
      this.#rebase(serata);
      this.#show(null);
      // Silent again since the read was asked: it may be old already.
      if (this.holds !== holds) this.stale = true;
      if (this.holds !== holds || this.name !== name || !this.unsent) {
        this.sending = false;
        if (this.unsent) return this.#flush();
        this.retryMs = 500;
        this.onStatus('saved');
        this.mend();
        return;
      }
    }
    // Le modifiche accumulate partono insieme: il server le applica in ordine.
    const queued = this.pending.filter((b) => !b.sent);
    if (!queued.length) {
      this.sending = false;
      return;
    }
    const batch = queued.length === 1 ? queued[0] : this.#merge(queued);
    batch.sent = true;
    batch.at = { seq: this.seq, doc: this.confirmed, sent: this.seq, steps: new Map(), own: new Set() };
    this.asked = batch.at;
    // What the server can show of this request: the last value of each thing.
    const last = new Map(batch.ops.map((o) => [`${o.k}:${o.id}`, o]));
    for (const o of last.values()) o.s = true;
    this.#keep();
    let r;
    try {
      r = await this.api.ops({ name, client: this.sender, by: this.by, ops: batch.ops.map(bare) });
    } catch (e) {
      this.sending = false;
      this.asked = null;
      batch.sent = false;
      // No answer, or one of something on the way: the server may have it.
      if (this.name === name && !batch.heard && !(e?.status >= 400 && e.status < 500)) {
        const request = { text: canonical(batch.ops.map(bare)), ops: batch.ops, at: batch.at, done: new Map() };
        this.lost = [...this.lost.slice(-19), request];
      }
      // Of an evening left meanwhile: its record is sent later.
      return this.name === name ? this.#failed(e, name) : this.#flush();
    }
    batch.ack = r.seq;
    if (this.name === name) {
      this.#dealt(batch.ops, r.seq);
      this.#accepted(batch, r.seq);
      // The evening was opened again meanwhile: a copy of this request waits,
      // and must be compared before it goes.
      if (!this.pending.includes(batch)) this.hold();
      this.#checkTaken();
      // Già compresa nello stato confermato (riletto dal server nel frattempo).
      if (r.seq <= this.seq) this.#dropBehind(batch);
      this.#keep();
      this.failing = false;
      if (this.#passed(batch.at, r.seq)) await this.#repair(batch, r.seq);
    }
    this.sending = false;
    this.asked = null;
    this.retryMs = 500;
    // A read that failed just now has said so: the server is not answering.
    if (!this.failing) this.onStatus('saved');
    this.failing = false;
    this.mend();
    return this.#flush();
  }

  #merge(batches) {
    const [merged] = held(opsOf(batches), actions(batches));
    const first = this.pending.indexOf(batches[0]);
    this.pending = this.pending.filter((b) => !batches.includes(b));
    this.pending.splice(first, 0, merged);
    return merged;
  }

  /** Rilegge la serata dal server, tenendo le modifiche non ancora confermate. */
  async resync() {
    if (!this.open) return;
    const name = this.name;
    const { holds, seq, missed } = this;
    const top = this.#top();
    let s;
    try {
      s = await this.api.get(name);
    } catch (e) {
      if (this.name === name) this.#failed(e, name);
      return;
    }
    if (this.failing) {
      this.failing = false;
      this.onStatus('heard');
    }
    // Older than what has arrived meanwhile.
    if (this.name !== name || (this.seq !== seq && s.seq < this.seq)) return;
    this.#queue(this.#gone(s, top));
    this.pending = this.pending.filter((b) => !(b.ack !== null && b.ack <= s.seq));
    // What is being sent is checked, if need be, once its answer is known.
    if (this.#behind && this.unsent && !this.sending) {
      this.#rebase(s);
    } else {
      this.confirmed = normalizeDoc(s.doc);
      this.seq = s.seq;
      if (!this.unsent && this.holds === holds) this.stale = false;
      this.#keep();
    }
    if (this.holds !== holds) this.stale = true;
    this.#show(null);
    this.#flush();
    this.mend();
    // Something arrived while reading that this read may not have.
    if (this.missed > missed && !this.sending) this.resync();
  }

  /** Il canale degli aggiornamenti si è (ri)aperto: qualcosa può essere andato perso. */
  reconnected() {
    this.hold();
    return this.unsent && !this.sending ? this.#flush() : this.resync();
  }

  /**
   * Two connected devices, one seating a group while the other deletes it, can
   * leave a table on the server with a group that is not there: whoever sees it
   * with nothing of its own waiting gives it back. Only once the whole evening
   * is shown: what the screen still has of another plan would be sent too.
   */
  mend() {
    if (!this.api || !this.open || this.unsent) return;
    const ops = freed(this.view());
    if (!ops.length) return;
    this.pending.push(...held(ops, 0));
    this.#keep();
    this.#show(touched(ops));
    this.#flush();
  }

  /** Un messaggio dal canale degli aggiornamenti. */
  receive(msg) {
    if (msg.from !== this.sender) for (const o of this.opening) if (o.name === msg.name) o.missed = true;
    if (!this.open || msg.name !== this.name) return;
    if (msg.type === 'deleted') {
      this.onStatus('gone', this.name);
      this.discard();
      return;
    }
    if (msg.type === 'replace') {
      if (msg.from !== this.sender) {
        this.hold();
        this.resync();
      }
      return;
    }
    if (msg.type !== 'ops') return;
    if (msg.seq > this.seq + 1) {
      // Something was lost on the way.
      this.hold();
      this.resync();
      return;
    }
    const own = msg.from === this.sender;
    const followed = this.#follow(msg);
    const view = this.view();
    if (msg.seq <= this.seq) {
      // Già compresa nello stato confermato: se è nostra, non è più in attesa.
      // Only by its number: a later change still on its way looks no different.
      if (own) {
        const batch = this.#ownBatch(msg);
        // Only the answer says that it is in the file.
        if (batch?.sent && batch.ack === null) batch.heard = msg.seq;
        else this.#dropBehind(batch);
        if (!batch?.sent && this.#landed(msg, followed, null, view).length) this.#show(null);
      } else {
        // A server that lost changes gives their numbers again.
        if (this.stale) {
          this.holds++;
          this.missed++;
        }
      }
      this.#keep();
      this.mend();
      this.#flush();
      return;
    }
    const { confirmed } = this;
    this.seq = msg.seq;
    this.confirmed = applyOps(confirmed, msg.ops);
    let shown = null;
    if (own) {
      const batch = this.#ownBatch(msg);
      if (batch?.sent && batch.ack === null) batch.heard = msg.seq;
      else if (batch) {
        this.#accepted(batch, msg.seq);
        this.#drop(batch);
      }
      // Given up: by the time this message came nothing was waiting for it.
      if (!batch?.sent) shown = [...msg.ops, ...this.#landed(msg, followed, confirmed, view)];
    } else shown = this.#theirs(msg, view);
    this.#keep();
    if (shown) this.#show(touched(shown));
    this.mend();
    this.#flush();
  }

  /** La modifica inviata che il server ha numerato seq, even if its answer was lost. */
  #ownBatch({ seq, ops }) {
    const text = canonical(ops.map(bare));
    return (
      this.pending.find((b) => b.ack === seq) ||
      this.pending.find((b) => b.ack === null && b.ops.some((o) => o.s) && canonical(b.ops.map(bare)) === text)
    );
  }

  /**
   * Drops an accepted batch that the confirmed state holds already. What others
   * did after it was hidden under it, and is shown now.
   */
  #dropBehind(batch) {
    if (!this.pending.includes(batch)) return;
    this.#drop(batch);
    this.#show(touched(batch.ops));
  }

  #drop(batch) {
    const i = this.pending.indexOf(batch);
    if (i >= 0) this.pending.splice(i, 1);
  }
}
