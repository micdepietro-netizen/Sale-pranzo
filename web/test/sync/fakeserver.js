// Server finto in memoria, con le stesse regole del server vero: numera le
// modifiche e le inoltra a tutti. I messaggi restano in coda finché il test
// non li consegna, così si possono ritardare, perdere o scambiare.
import { clone } from '../../src/core/clone.js';
import { applyOps, emptyDoc } from '../../src/sync/doc.js';

export class FakeServer {
  serate = new Map();
  queues = new Map();
  offline = false;

  #check() {
    if (this.offline) throw Object.assign(new Error('rete assente'), { status: 0 });
  }

  #broadcast(msg) {
    for (const q of this.queues.values()) q.push(clone(msg));
  }

  /** Richieste al server per il dispositivo client. */
  api(client) {
    this.queues.set(client, []);
    return {
      get: async (name) => {
        this.#check();
        const s = this.serate.get(name);
        if (!s) throw Object.assign(new Error('Serata non trovata.'), { status: 404 });
        return clone(s);
      },
      put: async ({ name, doc, keep, client: from }) => {
        this.#check();
        const s = this.serate.get(name);
        if (s && keep) return { ok: true, seq: s.seq, kept: true };
        const seq = (s?.seq || 0) + 1;
        this.serate.set(name, { name, seq, doc: clone(doc || emptyDoc()) });
        this.#broadcast({ type: 'replace', name, seq, from });
        return { ok: true, seq, kept: false };
      },
      ops: async ({ name, ops, client: from }) => {
        this.#check();
        const s = this.serate.get(name);
        if (!s) throw Object.assign(new Error('Serata non trovata.'), { status: 404 });
        s.seq++;
        s.doc = applyOps(s.doc, ops);
        this.#broadcast({ type: 'ops', name, seq: s.seq, ops, from });
        return { ok: true, seq: s.seq };
      },
    };
  }

  delete(name) {
    this.serate.delete(name);
    this.#broadcast({ type: 'deleted', name });
  }

  /** Messaggi in coda per un dispositivo. */
  queue(client) {
    return this.queues.get(client);
  }

  /** Consegna i messaggi in coda alla sessione (tutti, o i primi n). */
  deliver(client, session, n = Infinity) {
    const q = this.queues.get(client);
    const batch = q.splice(0, Math.min(n, q.length));
    for (const m of batch) session.receive(m);
    return batch.length;
  }
}

/** Aspetta che le promesse già avviate finiscano. */
export const settle = () => new Promise((r) => setTimeout(r, 0));
