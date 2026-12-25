// "Aggiornamenti" in the list of Altro: the version of the server and, when it
// updates itself, one button. What comes of it is told by a popup.
import { signal } from '@preact/signals';
import { view } from '../../../sync/update.js';
import { ask } from '../../controls/Confirm.jsx';
import { live } from '../../live/state.js';
import { rev } from '../../context.js';
import { STILL_SENDING, stillSending } from './waiting.js';

/** A popup of a title and its buttons. */
const popup = (title, action = 'OK', single = true) => ask({ title, action, single, centered: true });

/** Loads the page of the updated server. */
async function reload() {
  // The plan is saved on this device at every change; the changes to a shared
  // evening must reach the server first.
  if (await stillSending()) popup(STILL_SENDING);
  // Inside the app the page may be the copy it has: the app loads the server's.
  else if (live.config.fromApp && window.AndroidApp) window.AndroidApp.reloadFromServer();
  else window.location.reload();
}

async function offer(updates, version) {
  const yes = await popup(`Disponibile ${version}`, 'Aggiorna', false);
  updates.answered();
  if (yes) updates.ask('install');
}

const FAILED = { checkFailed: 'Controllo non riuscito', installFailed: 'Aggiornamento non riuscito' };

/** The count alone, so that each second redraws only this block. */
const seconds = signal(0);
live.updatesUI = {
  onTick: () => seconds.value++,
  // Wherever the person is by now; after the question that is open, if any.
  async onResult(updates, { kind, version }) {
    if (kind === 'available') offer(updates, version);
    else if (kind === 'current') popup('Nessun aggiornamento');
    else if (kind === 'updated') {
      if (await popup(`Aggiornato alla ${version}`, 'Ricarica')) reload();
    } else popup(FAILED[kind]);
  },
};

const PRESS = {
  check: (u) => u.ask('check'),
  offer: (u) => offer(u, u.latest),
  reload,
};

export function UpdatesCard() {
  void rev.value;
  void seconds.value;
  const v = live.updates && view(live.updates);
  if (!v) return null;
  const b = v.button;
  return (
    <>
      <h3 class="more-group">Aggiornamenti</h3>
      <div class="card updates">
        <p class="updates-version">{v.line}</p>
        {b && (
          <div class="updates-actions">
            <button
              type="button"
              class={b.press === 'offer' || b.press === 'reload' ? 'mini primary' : 'mini'}
              data-size="Controlla aggiornamenti"
              disabled={!b.press}
              onClick={() => PRESS[b.press](live.updates)}
            >
              {b.label}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
