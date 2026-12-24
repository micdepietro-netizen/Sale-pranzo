// A start of the Android app with changes left in its copy: they are sent from
// here, and then the app goes on to the page of the server.
import { lasting, sending } from '../view.js';
import { changesWaiting } from './connection.js';
import { live, usingCopy } from './state.js';

/** The app opens its copy under this address to have what waits sent first. */
const AT_START = '#send';
/** With nothing gone out for this long, the copy stays. */
const GIVE_UP_MS = 10000;
const LOOK_MS = 200;
/** What a person works with. A touch on the bare plan or page is not work. */
const CONTROL = 'button, input, select, textarea, label, a[href], [role="button"], [role="slider"], [data-table]';

/**
 * Calls done() at the first thing the person does here: a control touched, or
 * clicked with no touch as TalkBack does, or a key pressed. Closing the notice
 * that stays is not one. Returns how to stop.
 */
function atFirstWork(done) {
  const listening = new AbortController();
  const work = ({ type, target }) => {
    if (target.closest?.('.notice-stays') || (type !== 'keydown' && !target.closest?.(CONTROL))) return;
    listening.abort();
    done();
  };
  for (const type of ['pointerdown', 'click', 'keydown'])
    addEventListener(type, work, { capture: true, signal: listening.signal });
  return () => listening.abort();
}

/** To be called once the connection has been started. Never holds the page up. */
export function goOnWhenSent() {
  const app = window.AndroidApp;
  if (window.location.hash !== AT_START || !usingCopy() || !app?.reloadFromServer) return;
  let left = changesWaiting();
  let since = Date.now();
  sending.value = left > 0;
  // Once the person works in the copy, the app does not leave it by itself.
  let worked = false;
  const unwatch = atFirstWork(() => (worked = true));
  const stop = () => {
    clearInterval(timer);
    unwatch();
    sending.value = false;
  };
  const timer = setInterval(() => {
    const now = changesWaiting();
    if (now < left || (!now && live.api)) since = Date.now();
    left = now;
    sending.value = now > 0;
    if (live.lost) stop();
    else if (!now && live.api) {
      // What was not sent is told here: the page of the server does not know it.
      if (!worked && lasting.value.length) return;
      stop();
      if (!worked) app.reloadFromServer();
    } else if (Date.now() - since >= GIVE_UP_MS) stop();
  }, LOOK_MS);
}
