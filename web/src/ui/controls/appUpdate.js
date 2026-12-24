// The update message as the page shows it: the dialog, the notice, the bridge
// of the Android app.
import { onOutdated } from '../../sync/api.js';
import { live } from '../live/state.js';
import { progress } from '../view.js';
import { ask } from './Confirm.jsx';
import { updateMessage } from './updateMessage.js';

export const appUpdate = updateMessage({
  ask,
  app: window.AndroidApp,
  location: window.location,
  say: (text) => (progress.value = text),
  redraw: () => live.render(),
});

onOutdated(() => {
  // From here the page goes on as when the server does not answer.
  live.lost = true;
  appUpdate.refused();
  live.render();
});

// After the page has been drawn.
setTimeout(() => appUpdate.start());
