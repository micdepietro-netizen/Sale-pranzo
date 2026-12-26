// The changes to a shared evening not yet accepted by the server, kept on the
// device. Every tab writes its own record for each evening of each server, and
// takes over the records of the tabs that are closed.

export const PENDING_KEY = 'simSaleServer:pending:';
/** How long the other tabs have to say they are open. */
export const PING_MS = 200;
/** Format of a record: one of another format is dropped. */
const VERSION = 3;

const usable = (r) =>
  r?.v === VERSION &&
  typeof r.server === 'string' &&
  r.server !== '' &&
  typeof r.name === 'string' &&
  typeof r.base === 'object' &&
  r.base !== null &&
  Array.isArray(r.ops) &&
  r.ops.every((o) => typeof o?.k === 'string');

/**
 * @param {object} o
 * @param {Storage} o.storage
 * @param {BroadcastChannel|null} o.channel to the other tabs
 * @param {string} o.tab identifier of this tab
 * @param {() => void} [o.changed] told after what is kept has been changed
 */
export function pendingStore({ storage, channel, tab, later = setTimeout, now = Date.now, changed = () => {} }) {
  const mine = (server, name) => `${PENDING_KEY}${tab} ${server} ${name}`;
  const own = (key) => key.startsWith(`${PENDING_KEY}${tab} `);
  const tabOf = (key) => key.slice(PENDING_KEY.length).split(' ')[0];
  const listening = new Set();
  if (channel) {
    channel.onmessage = ({ data }) => {
      if (data?.ask) channel.postMessage({ alive: tab });
      else if (data?.alive) listening.forEach((heard) => heard.add(data.alive));
    };
  }

  /** Every readable record, its key with it. */
  function records() {
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
    const found = [];
    for (const key of keys.filter((k) => k.startsWith(PENDING_KEY))) {
      let r = null;
      try {
        r = JSON.parse(storage.getItem(key));
      } catch {
        // Unreadable: dropped below.
      }
      if (usable(r)) found.push({ ...r, key });
      else storage.removeItem(key);
    }
    // Taken over by a page closed before it could remove them.
    const taken = new Set(found.flatMap((r) => r.took ?? []));
    return found.filter((r) => {
      const old = taken.has(`${r.at} ${r.key}`);
      if (old) storage.removeItem(r.key);
      return !old;
    });
  }

  /**
   * write(record) keeps it; write(null, server, name) drops what was kept.
   * False when it could not be kept.
   */
  function write(record, server = record?.server, name = record?.name) {
    const key = mine(server, name);
    let done = true;
    try {
      if (record) storage.setItem(key, JSON.stringify({ v: VERSION, at: now(), ...record }));
      else storage.removeItem(key);
    } catch {
      done = false;
      // Full: an older record would send again what has been accepted since.
      try {
        storage.removeItem(key);
      } catch {
        // No storage at all: nothing is kept.
      }
    }
    changed();
    return done;
  }

  async function openTabs() {
    const heard = new Set();
    if (!channel) return heard;
    listening.add(heard);
    channel.postMessage({ ask: true });
    await new Promise((done) => later(done, PING_MS));
    listening.delete(heard);
    return heard;
  }

  /** The records this tab may touch, the oldest first: its own and those of closed tabs. */
  async function free() {
    try {
      const open = records().some((r) => !own(r.key)) ? await openTabs() : new Set();
      return records()
        .filter((r) => own(r.key) || !open.has(tabOf(r.key)))
        .sort((a, b) => a.at - b.at);
    } catch {
      return [];
    }
  }

  const waits = async (server) => (await free()).filter((r) => r.server === server && r.ops.length);

  return {
    write,
    /** How many changes of the server are kept and not accepted, of this tab and of any other. */
    count(server) {
      try {
        return records().reduce((total, r) => total + (r.server === server ? r.ops.length : 0), 0);
      } catch {
        return 0;
      }
    },
    /** Whether the record this tab wrote for the evening is still there. */
    holds(server, name) {
      try {
        return storage.getItem(mine(server, name)) !== null;
      } catch {
        return false;
      }
    },
    /**
     * What was kept for the evening of that server, now held by this tab:
     * {server, name, base, ops, n, at} or null.
     */
    async take(name, server) {
      const found = await free();
      const taken = found.filter((r) => r.name === name && r.server === server);
      try {
        // A closed tab with nothing waiting leaves only a base behind.
        const drop = () => {
          for (const r of found) if (!own(r.key) && (taken.includes(r) || !r.ops.length)) storage.removeItem(r.key);
        };
        if (!taken.length) {
          drop();
          return null;
        }
        const { base } = taken[taken.length - 1];
        const ops = taken.flatMap((r) => r.ops);
        const n = taken.reduce((total, r) => total + (r.ops.length ? (r.n ?? 1) : 0), 0);
        // When the newest of them was recorded.
        const at = Math.max(...taken.map((r) => r.at));
        const kept = { server, name, base, ops, n, at };
        // Written before the others go, naming them: a page closed in between
        // loses nothing and leaves nothing twice.
        const took = taken.filter((r) => !own(r.key)).map((r) => `${r.at} ${r.key}`);
        // Later than what it names: two records can never name each other.
        const written = write({ ...kept, at: at + 1, took });
        drop();
        // No room until they are gone.
        if (!written) write(kept);
        return kept;
      } catch {
        return null;
      }
    },
    /**
     * What closed tabs left waiting for the evening: {ops, n, drop()}. They stay
     * until drop(), which is to be called once they are kept elsewhere.
     */
    async left(name, server) {
      const found = (await waits(server)).filter((r) => r.name === name && !own(r.key));
      return {
        ops: found.flatMap((r) => r.ops),
        n: found.reduce((total, r) => total + (r.n ?? 1), 0),
        drop: () => {
          found.forEach((r) => storage.removeItem(r.key));
          changed();
        },
      };
    },
    /** The evenings of the server with changes waiting, and how many: [{name, count}]. */
    async waiting(server) {
      const counts = new Map();
      for (const r of await waits(server)) counts.set(r.name, (counts.get(r.name) ?? 0) + (r.n ?? 1));
      return [...counts].map(([name, count]) => ({ name, count }));
    },
    /** Drops what waits for the server, or for one of its evenings. */
    async drop(server, name) {
      const found = (await waits(server)).filter((r) => name === undefined || r.name === name);
      for (const r of found) storage.removeItem(r.key);
      changed();
    },
    close: () => channel?.close(),
  };
}
