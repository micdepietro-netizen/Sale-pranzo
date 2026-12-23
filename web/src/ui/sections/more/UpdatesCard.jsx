// "Aggiornamenti" in the list of Altro: the version of the server and, when it
// updates itself, the buttons.
import { view } from '../../../sync/update.js';
import { live } from '../../live/state.js';
import { rev } from '../../context.js';
import { STILL_SENDING, stillSending } from './waiting.js';

/** Loads the page of the updated server. */
async function reload() {
  // The plan is saved on this device at every change; the changes to a shared
  // evening must reach the server first.
  if (await stillSending()) live.updates.hold(STILL_SENDING);
  // Inside the app the page may be the copy it has: the app loads the server's.
  else if (live.config.fromApp && window.AndroidApp) window.AndroidApp.reloadFromServer();
  else window.location.reload();
}

export function UpdatesCard() {
  void rev.value;
  const v = live.updates && view(live.updates);
  if (!v) return null;
  const button = (shown, text, onClick, primary) =>
    shown && (
      <button type="button" class={primary ? 'mini primary' : 'mini'} disabled={v.busy} onClick={onClick}>
        {text}
      </button>
    );
  return (
    <>
      <h3 class="more-group">Aggiornamenti</h3>
      <div class="card updates">
        <p class="updates-version">{v.line}</p>
        <div role="status">
          {v.message && <p>{v.message}</p>}
          {v.warning && <p class="updates-warning">{v.warning}</p>}
        </div>
        {(v.install || v.reload || v.check) && (
          <div class="updates-actions">
            {button(v.install, 'Aggiorna adesso', () => live.updates.ask('install'), true)}
            {button(v.reload, 'Ricarica', reload, true)}
            {button(v.check, 'Controlla aggiornamenti', () => live.updates.ask('check'))}
          </div>
        )}
      </div>
    </>
  );
}
