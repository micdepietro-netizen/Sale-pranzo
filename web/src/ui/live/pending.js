// The changes to a shared evening not yet accepted by the server, kept on the
// device. Every tab writes its own record, and takes over the records of the
// tabs that are closed, so that no change is sent twice.

export const PENDING_KEY = 'simSaleServer:pending:';
/** How long the other tabs have to say they are open. */
export const PING_MS = 200;
/** Format of a record: one of another format is dropped. */
const VERSION = 2;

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
 */
export function pendingStore({ storage, channel, tab, later = setTimeout, now = Date.now }) {
  // One record for each server: work on one leaves the other's alone.
  const mine = (server) => `${PENDING_KEY}${tab} ${server}`;
  const own = (key) => key.startsWith(mine(''));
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
    return found;
  }

  /** write(record) keeps it; write(null, server) drops what was kept. */
  function write(record, server = record?.server) {
    const key = mine(server);
    try {
      if (record) storage.setItem(key, JSON.stringify({ v: VERSION, at: now(), ...record }));
      else storage.removeItem(key);
    } catch {
      // Full: an older record would send again what has been accepted since.
      try {
        storage.removeItem(key);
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
     * What was kept for the evening of that server, now held by this tab:
     * {server, name, client, base, ops} or null.
     */
    async take(name, server) {
      try {
        const open = records().some((r) => !own(r.key)) ? await openTabs() : new Set();
        const free = records()
          .filter((r) => own(r.key) || !open.has(tabOf(r.key)))
          .sort((a, b) => a.at - b.at);
        const taken = free.filter((r) => r.name === name && r.server === server);
        // A closed tab with nothing waiting leaves only a base behind.
        for (const r of free) if (taken.includes(r) || !r.ops.length) storage.removeItem(r.key);
        if (!taken.length) return null;
        const { client, base } = taken[taken.length - 1];
        const kept = { server, name, client, base, ops: taken.flatMap((r) => r.ops) };
        write(kept);
        return kept;
      } catch {
        return null;
      }
    },
    close: () => channel?.close(),
  };
}
