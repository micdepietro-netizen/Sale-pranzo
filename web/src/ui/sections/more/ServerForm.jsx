// The connection to the server, in the browser: the Android app has its own.
import { useState } from 'preact/hooks';
import { connect, forget } from '../../live/connection.js';
import { live, statusText } from '../../live/state.js';
import { rev } from '../../context.js';
import { mayDrop } from './waiting.js';

const FIELDS = [
  ['server', 'Indirizzo del server', { placeholder: '100.64.0.5', autocomplete: 'off', inputMode: 'url' }],
  ['name', 'Il tuo nome', { autocomplete: 'name' }],
  ['device', 'Dispositivo', { placeholder: 'Tablet sala' }],
  [
    'pin',
    'Codice di accesso',
    { type: 'password', inputMode: 'numeric', maxLength: 6, autocomplete: 'current-password' },
  ],
];

async function disconnect() {
  if (await mayDrop('Scollega')) forget();
}

function Form() {
  const [values, setValues] = useState(() =>
    Object.fromEntries(FIELDS.map(([key]) => [key, live.config?.[key] || ''])),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const onSubmit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    live.message = '';
    live.render();
    const typed = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()]));
    const failed = await connect({ ...live.config, ...typed });
    setBusy(false);
    if (failed) setError(failed.message);
  };
  return (
    <form class="card server-form" aria-label="Collegamento al server" onSubmit={onSubmit}>
      {FIELDS.map(([key, label, props]) => (
        <label key={key}>
          {label}
          <input
            type="text"
            {...props}
            value={values[key]}
            onInput={(e) => setValues({ ...values, [key]: e.currentTarget.value })}
          />
        </label>
      ))}
      <p class="more-problem" role="alert">
        {busy ? 'Verifica del codice…' : error}
      </p>
      <button type="submit" class="pri" disabled={busy}>
        Collega
      </button>
    </form>
  );
}

export function ServerForm() {
  void rev.value;
  const state = statusText();
  if (!live.api) return <Form />;
  return (
    <div class="card server-form">
      <p>{state === 'collegato' ? 'Collegato al server.' : state}</p>
      {!live.config.fromApp && (
        <button type="button" class="second" onClick={disconnect}>
          Scollega
        </button>
      )}
    </div>
  );
}
