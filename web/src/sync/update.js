// Updates of the server as the simulator sees them: what was asked, how it is
// going, what the button says and which result to announce. No DOM here.

/** How often the state is read while something is going on. */
export const POLL_MS = 2000;
/** How long a server that restarts may stay silent. */
export const SILENCE_MS = 120000;
/** Time limit of a check, and of an install to start. */
export const CHECK_LIMIT_MS = 120000;
/** Time limit of an install: beyond the download, the install and the rollback. */
export const INSTALL_LIMIT_MS = 900000;
/** The server takes one check in this long. */
export const CHECK_EVERY_S = 60;

const RUNNING = { checking: 'checking', installing: 'installing' };

/** The line and the one button of the updates, or null to show nothing. */
export function view(u) {
  if (!u.support || !u.version) return null;
  return { line: `Server ${u.version}`, button: u.support === 'on' ? button(u) : null };
}

function button(u) {
  const left = u.secondsLeft();
  const wait = { label: left ? `Attendi ${left}` : 'Attendi' };
  if (u.phase === 'installing') return { label: 'Aggiornamento…' };
  if (u.phase === 'checking') return wait;
  if (u.phase === 'updated') return { label: 'Ricarica', press: 'reload' };
  // While its popup is open the new version is not on the button yet.
  if (u.phase === 'available' && !(u.offered && left)) return { label: 'Aggiorna', press: 'offer' };
  return left ? wait : { label: 'Controlla aggiornamenti', press: 'check' };
}

export class Updates {
  /**
   * @param {object} o
   * @param {object} o.api         server requests: update, askUpdate, ping
   * @param {() => void} o.onChange what to show has changed
   * @param {() => void} [o.onTick] only the count has changed
   * @param {(r: {kind: string, version: string}) => void} [o.onResult] how what was asked here ended:
   *        'current', 'available', 'updated', 'checkFailed' or 'installFailed'
   */
  constructor({
    api,
    onChange,
    onTick = onChange,
    onResult = () => {},
    later = (fn, ms) => setTimeout(fn, ms),
    cancel = (t) => clearTimeout(t),
    now = () => Date.now(),
  }) {
    Object.assign(this, { api, onChange, onTick, onResult, later, cancel, now });
    /** null: unknown or an old server; 'off': no automatic updates; 'on'. */
    this.support = null;
    this.version = '';
    this.phase = 'idle';
    this.latest = '';
    this.action = '';
    /** The clock time the next check can be asked at. */
    this.until = 0;
    this.ticker = null;
    /** A popup about the new version is waiting for its answer. */
    this.offered = false;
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
    this.cancel(this.ticker);
  }

  /** Seconds before another check, by the clock: the device may have slept. */
  secondsLeft() {
    return Math.max(0, Math.ceil((this.until - this.now()) / 1000));
  }

  /** The popup about the new version has been answered. */
  answered() {
    this.offered = false;
    this.onChange();
  }

  #count(seconds) {
    this.until = this.now() + seconds * 1000;
    this.#tick();
  }

  /** Redraws each time the number of seconds left changes. */
  #tick() {
    this.cancel(this.ticker);
    const ms = this.until - this.now();
    if (ms <= 0) return;
    this.ticker = this.later(
      () => {
        this.#tick();
        this.onTick();
      },
      ms % 1000 || 1000,
    );
  }

  #tell(kind) {
    this.onResult({ kind, version: this.latest });
  }

  /** What was asked ends badly; announced only if it was asked here. */
  #fail({ action, mine }, more) {
    this.#end('failed', more);
    if (mine) this.#tell(action === 'install' ? 'installFailed' : 'checkFailed');
  }

  #show(phase, more = {}) {
    Object.assign(this, more, { phase });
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
      this.#watch(action, null, false);
    } else if (s?.state === 'available' && s.latest !== r.version) this.#show('available', { latest: s.latest });
    else this.#show(this.phase === 'available' ? 'idle' : this.phase);
  }

  /** Asks the server to 'check' or to 'install' and follows the answer. */
  async ask(action) {
    if (this.stopped || this.wait || this.phase in RUNNING) return;
    this.asked++;
    const check = action === 'check';
    const asking = { action, mine: true };
    // Counted from the press, then again from when the server takes it.
    if (check) this.#count(CHECK_EVERY_S);
    this.#show(check ? 'checking' : 'installing', { action });
    let base;
    try {
      // The state before the request: only a newer one is its answer. The
      // clock of this device is not compared with the one of the server.
      base = (await this.api.update()).status?.at ?? 0;
      if (this.stopped) return;
      await this.api.askUpdate(action);
      if (this.stopped) return;
      if (check) this.#count(CHECK_EVERY_S);
    } catch (e) {
      if (this.stopped) return;
      // Asked too soon, by another device or before the page was loaded again.
      if (e.status === 429) {
        this.#count(e.retryAfter || CHECK_EVERY_S);
        return this.#show('idle');
      }
      if (check) this.#count(0);
      if (e.status === 503) return this.#fail(asking, { support: 'off' });
      // Already running: its state is shown.
      if (e.status !== 409) return this.#fail(asking);
      base = null;
    }
    if (!this.stopped) this.#watch(action, base, true);
  }

  #watch(action, base, mine) {
    this.wait = { action, mine, base, since: this.now(), started: base === null, silentSince: null };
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
      if (!RUNNING[s.state]) return this.#finish(wait, s);
      // The check that comes before an install is part of it.
      const phase = wait.action === 'install' ? 'installing' : RUNNING[s.state];
      if (phase !== this.phase) this.#show(phase);
    }
    this.#limit(wait);
  }

  /** No answer: a restarting server is silent for a while, which is no failure. */
  #silent(wait, error) {
    if (error.status === 404) return this.#fail(wait, { support: null });
    if (error.status > 0 && error.status < 500) return this.#fail(wait);
    wait.silentSince ??= this.now();
    if (this.now() - wait.silentSince >= SILENCE_MS) return this.#fail(wait);
    this.#next();
  }

  #limit(wait) {
    const limit = wait.action === 'install' && wait.started ? INSTALL_LIMIT_MS : CHECK_LIMIT_MS;
    if (this.now() - wait.since < limit) return this.#next();
    this.#fail(wait);
  }

  #finish(wait, s) {
    if (s.state === 'failed') return this.#fail(wait);
    if (s.state === 'updated') {
      this.#end('updated', { latest: s.version || s.latest });
      // Installed by others while only a check was asked here: the button says it.
      if (wait.mine && wait.action === 'install') this.#tell('updated');
      return;
    }
    const newer = s.state === 'available' && s.latest !== this.version;
    this.offered = newer && wait.mine;
    this.#end(newer ? 'available' : 'current', { latest: s.latest });
    if (wait.mine) this.#tell(newer ? 'available' : 'current');
  }
}
