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

/** To be called once the connection has been started. Never holds the page up. */
export function goOnWhenSent() {
  const app = window.AndroidApp;
  if (window.location.hash !== AT_START || !usingCopy() || !app?.reloadFromServer) return;
  let left = changesWaiting();
  let since = Date.now();
  sending.value = left > 0;
  const stop = () => {
    clearInterval(timer);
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
      if (lasting.value.length) return;
      stop();
      app.reloadFromServer();
    } else if (Date.now() - since >= GIVE_UP_MS) stop();
  }, LOOK_MS);
}
