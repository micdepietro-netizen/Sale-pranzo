// Riquadro «Modifica insieme»: collegamento al server e chi è collegato.
import { esc } from '../../core/format.js';
import { loadConfig } from '../../sync/config.js';
import { $ } from '../dom.js';
import { connect, disconnect, forget, leaveEvening } from '../live/connection.js';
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

export function renderServer() {
  const on = !!live.api;
  $('srvSt').textContent = statusText();
  $('srvForm').classList.toggle('hide', on);
  $('srvOn').classList.toggle('hide', !on);
  $('srvOff').classList.toggle('hide', !!live.config?.fromApp);
  $('srvLeave').classList.toggle('hide', !sharing());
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
    if (error) $('srvSt').textContent = error;
  };
  $('srvOff').onclick = () => {
    const keep = live.config;
    forget();
    fillForm({ ...keep, pin: '' });
  };
  $('srvLeave').onclick = leaveEvening;
}

/** All'avvio: compila il modulo e, se c'è tutto, si collega da solo. */
export async function startServer() {
  const c = loadConfig({ android: window.AndroidApp, storage: localStorage, location: window.location });
  live.config = c;
  fillForm(c);
  renderServer();
  if (c.server && c.name && c.pin) {
    const error = await connect(c);
    if (error) {
      disconnect();
      $('srvSt').textContent = error;
    }
  }
}
