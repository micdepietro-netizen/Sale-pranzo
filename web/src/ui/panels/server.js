// Riquadro «Modifica insieme»: collegamento al server e chi è collegato.
import { esc } from '../../core/format.js';
import { loadConfig } from '../../sync/config.js';
import { view } from '../../sync/update.js';
import { $ } from '../dom.js';
import { connect, forget, leaveEvening } from '../live/connection.js';
import { live, sharing } from '../live/state.js';

/** Testo di stato del collegamento. */
export function statusText() {
  if (!live.api) return 'Non collegato: la pianta e le serate restano su questo dispositivo.';
  if (live.message) return live.message;
  if (!live.connected) return 'Collegamento al server in corso…';
  if (sharing()) {
    const waiting = live.session.waiting ? ' Modifiche in invio…' : '';
    return `Serata aperta: «${live.session.name}». Le modifiche si vedono subito sugli altri dispositivi.${waiting}`;
  }
  return 'Collegato al server. Apri o salva una serata per modificarla insieme agli altri.';
}

/** Dentro l'app Android: la configurazione è dell'app. */
const android = () => (live.config?.fromApp ? window.AndroidApp : null);

/** L'app Android sta usando la copia della pagina che ha dentro, non quella del server. */
const usingCopy = () => !!android() && window.location.protocol === 'file:';

/** Writes a status text only when it changes, so it is announced once. */
function say(id, text) {
  const el = $(id);
  if (el.textContent !== text) el.textContent = text;
}

/** Version of the server and its update buttons. */
function renderUpdates() {
  const v = live.updates && view(live.updates);
  $('srvUpdate').classList.toggle('hide', !v);
  say('updVer', v?.line || '');
  say('updSt', v?.message || '');
  say('updWarn', v?.warning || '');
  for (const [id, shown] of [
    ['updCheck', v?.check],
    ['updInstall', v?.install],
    ['updReload', v?.reload],
  ]) {
    $(id).classList.toggle('hide', !shown);
    $(id).disabled = !!v?.busy;
  }
}

/** Loads the page of the updated server. */
function reload() {
  // The plan is saved on this device at every change; the changes to a shared
  // evening must reach the server first.
  if (live.session?.unsent) live.updates.hold('Modifiche ancora in invio: riprova tra un momento.');
  // Inside the app the page may be the copy it has: the app loads the server's.
  else if (android()) window.AndroidApp.reloadFromServer();
  else window.location.reload();
}

export function renderServer() {
  const on = !!live.api;
  $('srvSt').textContent = statusText();
  $('srvApp').classList.toggle('hide', !android());
  $('srvCopy').classList.toggle('hide', !usingCopy());
  $('srvReload').classList.toggle('hide', !usingCopy());
  $('srvForm').classList.toggle('hide', on || !!android());
  $('srvOn').classList.toggle('hide', !on);
  $('srvOff').classList.toggle('hide', !!live.config?.fromApp);
  $('srvLeave').classList.toggle('hide', !sharing());
  renderUpdates();
  const me = live.config?.client;
  const open = live.session?.name;
  $('who').innerHTML = on
    ? live.people
        .map((p) => {
          const same = open && p.serata === open;
          const where = p.serata ? ` · ${esc(p.serata)}` : '';
          const self = p.client === me ? ' (tu)' : '';
          return `<li class="${same ? 'same' : ''}"><i aria-hidden="true"></i>${esc(p.name)}${p.device ? ' · ' + esc(p.device) : ''}${self}${where}</li>`;
        })
        .join('')
    : '';
}

function fillForm(c) {
  $('srvAddr').value = c.server || '';
  $('srvName').value = c.name || '';
  $('srvDev').value = c.device || '';
  $('srvPin').value = c.pin || '';
}

export function bindServer() {
  $('srvConnect').onclick = async () => {
    const button = $('srvConnect');
    button.disabled = true;
    live.message = '';
    $('srvSt').textContent = 'Verifica del codice…';
    const error = await connect({
      ...(live.config || {}),
      server: $('srvAddr').value.trim(),
      name: $('srvName').value.trim(),
      device: $('srvDev').value.trim(),
      pin: $('srvPin').value.trim(),
    });
    button.disabled = false;
    if (error) $('srvSt').textContent = error.message;
  };
  $('srvSettings').onclick = () => window.AndroidApp?.openSettings?.();
  $('srvReload').onclick = () => window.AndroidApp?.reloadFromServer?.();
  $('srvOff').onclick = () => {
    const keep = live.config;
    forget();
    fillForm({ ...keep, pin: '' });
  };
  $('srvLeave').onclick = leaveEvening;
  $('updCheck').onclick = () => live.updates.ask('check');
  $('updInstall').onclick = () => live.updates.ask('install');
  $('updReload').onclick = reload;
}

/** Dopo quanto riprovare a collegarsi se all'avvio il server non risponde. */
export const RETRY_START_MS = 15000;

/** All'avvio: compila il modulo e, se c'è tutto, si collega da solo. */
export async function startServer(later = (fn, ms) => setTimeout(fn, ms)) {
  const c = loadConfig({ android: window.AndroidApp, storage: localStorage, location: window.location });
  live.config = c;
  fillForm(c);
  renderServer();
  if (!(c.server && c.name && c.pin)) return;
  const attempt = async () => {
    if (live.api) return;
    const error = await connect(live.config);
    if (!error) return;
    renderServer();
    if (error.status === 0) {
      // Server spento o Tailscale non attivo: si riprova da soli.
      $('srvSt').textContent =
        'Il server non risponde: riprovo tra poco. Intanto la pianta resta su questo dispositivo.';
      later(attempt, RETRY_START_MS);
    } else $('srvSt').textContent = error.message;
  };
  await attempt();
}
