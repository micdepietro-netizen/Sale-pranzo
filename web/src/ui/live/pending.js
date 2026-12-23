// The changes to a shared evening not yet accepted by the server, kept on the
// device. Every tab writes its own record, and takes over the records of the
// tabs that are closed, so that no change is sent twice.

export const PENDING_KEY = 'simSaleServer:pending:';
/** How long the other tabs have to say they are open. */
export const PING_MS = 200;
/** Format of a record: one of another format is dropped. */
const VERSION = 1;

const usable = (r) =>
  r?.v === VERSION &&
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
 */
export function pendingStore({ storage, channel, tab, later = setTimeout, now = Date.now }) {
  const mine = PENDING_KEY + tab;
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
    return found;
  }

  function write(record) {
    try {
      if (record) storage.setItem(mine, JSON.stringify({ v: VERSION, at: now(), ...record }));
      else storage.removeItem(mine);
    } catch {
      // Full: an older record would send again what has been accepted since.
      try {
        storage.removeItem(mine);
      } catch {
        // No storage at all: nothing is kept.
      }
    }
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

  return {
    write,
    /**
     * What was kept for the evening, now held by this tab: {name, base, ops}
     * or null.
     */
    async take(name) {
      try {
        const open = records().some((r) => r.key !== mine) ? await openTabs() : new Set();
        const free = records()
          .filter((r) => r.key === mine || !open.has(r.key.slice(PENDING_KEY.length)))
          .sort((a, b) => a.at - b.at);
        const taken = free.filter((r) => r.name === name);
        // A closed tab with nothing waiting leaves only a base behind.
        for (const r of free) if (r.name === name || !r.ops.length) storage.removeItem(r.key);
        if (!taken.length) return null;
        const { client, base } = taken[taken.length - 1];
        const kept = { name, client, base, ops: taken.flatMap((r) => r.ops) };
        write(kept);
        return kept;
      } catch {
        return null;
      }
    },
    close: () => channel?.close(),
  };
}
