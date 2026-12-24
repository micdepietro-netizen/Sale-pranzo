// Riepilogo: how the evening went, its hours and times.
import { Icon } from '../../controls/Icon.jsx';
import { Row } from '../../controls/Rows.jsx';

const FIELDS = [
  { key: 'open', label: 'Apertura', type: 'time' },
  { key: 'last', label: 'Ultimo ingresso', type: 'time' },
  { key: 'close', label: 'Chiusura', type: 'time' },
  { key: 'reset', label: 'Riassetto del tavolo', type: 'number', max: 60 },
  { key: 'wait', label: 'Attesa massima', type: 'number', max: 90 },
];

function Field({ label, type, max, value, onChange }) {
  const number = type === 'number';
  const change = (e) => {
    // An emptied field keeps what it had.
    if (e.target.value === '') e.target.value = value;
    else onChange(e.target.value);
  };
  return (
    <li>
      <label>
        <span class="summary-label">{label}</span>
        <span class="pill">
          <input
            type={type}
            aria-label={number ? label + ', minuti' : label}
            min={number ? 0 : undefined}
            max={max}
            step={number ? 5 : undefined}
            inputmode={number ? 'numeric' : undefined}
            value={value}
            onChange={change}
          />
          {number && <span aria-hidden="true">min</span>}
        </span>
      </label>
    </li>
  );
}

/** numbers: {label, value, note?, problem?}[]; sim has the hours and times. */
export function Summary({ numbers, sim, timed, onSim, linkRef, onHalfHours }) {
  // A timed evening has no queue, and nobody waits in it.
  const fields = timed ? FIELDS.filter((f) => f.key !== 'wait') : FIELDS;
  return (
    <div class="summary">
      <h3>Com’è andata</h3>
      <ul class="summary-card">
        {numbers.map(({ label, value, note, problem }) => (
          <li key={label} class={problem ? 'problem' : undefined}>
            <span class="summary-label">
              {label}
              {note && <small>{note}</small>}
            </span>
            <strong>{value}</strong>
          </li>
        ))}
      </ul>
      <h3>Orari e tempi</h3>
      <ul class="summary-card">
        {fields.map((f) => (
          <Field key={f.key} {...f} value={sim[f.key]} onChange={(value) => onSim(f.key, value)} />
        ))}
      </ul>
      <div class="summary-card" ref={linkRef}>
        <Row text="Tabella ogni 30 minuti" value={<Icon name="chevron-right" />} onClick={onHalfHours} />
      </div>
    </div>
  );
}
