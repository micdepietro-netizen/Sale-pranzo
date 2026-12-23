// Updates of the server as the simulator sees them: what was asked, how it is
// going and what to show. No DOM here.

/** How often the state is read while something is going on. */
export const POLL_MS = 2000;
/** How long a server that restarts may stay silent. */
export const SILENCE_MS = 120000;
/** Time limit of a check, and of an install to start. */
export const CHECK_LIMIT_MS = 120000;
/** Time limit of an install: beyond the download, the install and the rollback. */
export const INSTALL_LIMIT_MS = 900000;

const RUNNING = { checking: 'checking', installing: 'installing' };

const MESSAGES = {
  checking: () => 'Controllo in corso…',
  current: () => 'Il server è già aggiornato.',
  available: (u) => `Disponibile la ${u.latest}.`,
  installing: () => 'Aggiornamento in corso: il server si ferma per qualche secondo.',
  updated: (u) => `Server aggiornato alla ${u.latest}.`,
  failed: (u) => u.error,
};

/** What to show for the updates, or null to show nothing. */
export function view(u) {
  if (!u.support || !u.version) return null;
  const on = u.support === 'on';
  const phase = u.phase;
  // While busy the button that was pressed stays, disabled.
  const install = on && (phase === 'available' || (phase === 'installing' && u.action === 'install'));
  const reload = on && phase === 'updated';
  return {
    line: `Server ${u.version}`,
    message: u.note || MESSAGES[phase]?.(u) || '',
    warning: phase === 'available' ? 'Il server si ferma per qualche secondo.' : '',
    busy: phase in RUNNING,
    check: on && !install && !reload,
    install,
    reload,
  };
}

export class Updates {
  /**
   * @param {object} o
   * @param {object} o.api         server requests: update, askUpdate, ping
   * @param {() => void} o.onChange what to show has changed
   */
  constructor({
    api,
    onChange,
    later = (fn, ms) => setTimeout(fn, ms),
    cancel = (t) => clearTimeout(t),
    now = () => Date.now(),
  }) {
    Object.assign(this, { api, onChange, later, cancel, now });
    /** null: unknown or an old server; 'off': no automatic updates; 'on'. */
    this.support = null;
    this.version = '';
    this.phase = 'idle';
    this.latest = '';
    this.error = '';
    this.note = '';
    this.action = '';
    this.wait = null;
    this.timer = null;
    this.asked = 0;
    this.stopped = false;
  }

  /** Stops polling: answers still on their way are ignored. */
  stop() {
    this.stopped = true;
    this.wait = null;
    this.cancel(this.timer);
  }

  /** A message of the page about the buttons, until the next change. */
  hold(note) {
    this.note = note;
    this.onChange();
  }

  #show(phase, more = {}) {
    Object.assign(this, more, { phase, note: '' });
    this.onChange();
  }

  #end(phase, more) {
    this.wait = null;
    this.cancel(this.timer);
    this.#show(phase, more);
  }

  /**
   * Reads the state once, on connecting and when the server comes back. Old
   * results are not shown: only a new version and a work in progress, which is
   * then followed.
   */
  async refresh() {
    if (this.stopped || this.wait) return;
    const asked = this.asked;
    const stale = () => this.stopped || asked !== this.asked;
    let r;
    try {
      r = await this.api.update();
    } catch (e) {
      if (stale()) return;
      if (e.status === 404) this.#end('idle', { support: null });
      if (e.status === 503) {
        const ping = await this.api.ping().catch(() => null);
        if (!stale() && ping) this.#end('idle', { support: 'off', version: ping.version });
      }
      return;
    }
    if (stale()) return;
    const before = this.version;
    this.support = 'on';
    this.version = r.version;
    const s = r.status;
    if (before && before !== r.version) this.#show('updated', { latest: r.version });
    else if (RUNNING[s?.state]) {
      const action = s.state === 'installing' ? 'install' : 'check';
      this.#show(RUNNING[s.state], { action });
      this.#watch(action, null);
    } else if (s?.state === 'available' && s.latest !== r.version) this.#show('available', { latest: s.latest });
    else this.#show(this.phase === 'available' ? 'idle' : this.phase);
  }

  /** Asks the server to 'check' or to 'install' and follows the answer. */
  async ask(action) {
    if (this.stopped || this.wait || this.phase in RUNNING) return;
    this.asked++;
    this.#show(action === 'install' ? 'installing' : 'checking', { action });
    let base;
    try {
      // The state before the request: only a newer one is its answer. The
      // clock of this device is not compared with the one of the server.
      base = (await this.api.update()).status?.at ?? 0;
      if (this.stopped) return;
      await this.api.askUpdate(action);
    } catch (e) {
      if (this.stopped) return;
      // Already running: its state is shown.
      if (e.status === 503) return this.#end('failed', { error: e.message, support: 'off' });
      if (e.status !== 409) return this.#end('failed', { error: e.message });
      base = null;
    }
    if (!this.stopped) this.#watch(action, base);
  }

  #watch(action, base) {
    this.wait = { action, base, since: this.now(), started: base === null, silentSince: null };
    this.#next();
  }

  #next() {
    this.timer = this.later(() => this.#poll(), POLL_MS);
  }

  async #poll() {
    const wait = this.wait;
    if (!wait) return;
    let r = null;
    let error = null;
    try {
      r = await this.api.update();
    } catch (e) {
      error = e;
    }
    if (this.wait !== wait) return;
    if (error) return this.#silent(wait, error);
    wait.silentSince = null;
    this.version = r.version;
    const s = r.status;
    if (s && (wait.base === null || s.at > wait.base)) {
      wait.started = true;
      if (!RUNNING[s.state]) return this.#finish(s);
      // The check that comes before an install is part of it.
      const phase = wait.action === 'install' ? 'installing' : RUNNING[s.state];
      if (phase !== this.phase) this.#show(phase);
    }
    this.#limit(wait);
  }

  /** No answer: a restarting server is silent for a while, which is no failure. */
  #silent(wait, error) {
    if (error.status === 404) return this.#end('idle', { support: null });
    if (error.status > 0 && error.status < 500) return this.#end('failed', { error: error.message });
    wait.silentSince ??= this.now();
    if (this.now() - wait.silentSince >= SILENCE_MS) return this.#end('failed', { error: 'Il server non risponde.' });
    this.#next();
  }

  #limit({ action, since, started }) {
    const install = action === 'install';
    const limit = install && started ? INSTALL_LIMIT_MS : CHECK_LIMIT_MS;
    if (this.now() - since < limit) return this.#next();
    const what = install ? 'L’aggiornamento' : 'Il controllo';
    const how = !started ? 'partito: riprova.' : install ? 'finito: ricontrolla.' : 'finito: riprova.';
    this.#end('failed', { error: `${what} non è ${how}` });
  }

  #finish(s) {
    if (s.state === 'failed') return this.#end('failed', { error: s.error || 'Aggiornamento non riuscito.' });
    if (s.state === 'updated') return this.#end('updated', { latest: s.version || s.latest });
    const newer = s.state === 'available' && s.latest !== this.version;
    this.#end(newer ? 'available' : 'current', { latest: s.latest });
  }
}
