// Pagina di configurazione: compila i campi, verifica il server e passa i
// dati all'app Android, che apre il simulatore.
import { FIELDS, checkFields, cleanFields, verify } from './form.js';

const $ = (id) => document.getElementById(id);
const app = window.AndroidApp;

function current() {
  try {
    return JSON.parse(app?.config?.() || '{}') || {};
  } catch {
    return {};
  }
}

function showErrors(errors) {
  for (const f of FIELDS) {
    $('e-' + f).textContent = errors[f] || '';
    $(f).setAttribute('aria-invalid', errors[f] ? 'true' : 'false');
  }
}

function say(text, problem = false) {
  $('status').textContent = text;
  $('status').classList.toggle('problem', problem);
}

async function submit(e) {
  e.preventDefault();
  const raw = Object.fromEntries(FIELDS.map((f) => [f, $(f).value]));
  const errors = checkFields(raw);
  showErrors(errors);
  if (Object.keys(errors).length) {
    $(FIELDS.find((f) => errors[f])).focus();
    return;
  }
  const fields = cleanFields(raw);
  const button = $('save');
  button.disabled = true;
  say('Verifica del collegamento…');
  const problem = await verify(fields);
  button.disabled = false;
  if (problem) {
    say(problem, true);
    return;
  }
  say('Collegato. Apro il simulatore…');
  app?.saveConfig(fields.device, fields.name, fields.server, fields.pin);
}

const c = current();
$('device').value = c.device || '';
$('name').value = c.name || '';
$('server').value = (c.server || '').replace(/^http:\/\//, '');
$('pin').value = c.pin || '';
$('version').textContent = app?.appVersion?.() || '';
$('form').addEventListener('submit', submit);
$('cancel').classList.toggle('hide', !c.server);
$('cancel').onclick = () => app?.closeSettings?.();
