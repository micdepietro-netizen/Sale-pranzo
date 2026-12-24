// The random example: today's fields, on a page of their own.
import { useRef, useState } from 'preact/hooks';
import { Back } from '../../controls/Back.jsx';
import { Icon } from '../../controls/Icon.jsx';
import { usePageFocus } from '../../controls/pageFocus.js';

const SHARES = ['% coppie', '% gruppi da 3 o 4', '% gruppi da 5 a 8', '% gruppi da 9 a 16'];

function Count({ label, value, min, max, onInput }) {
  return (
    <label class="row">
      <span class="stepper-name">{label}</span>
      <input
        aria-label={label}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        onInput={(e) => onInput(e.currentTarget.value)}
      />
    </label>
  );
}

/** onWrite(gen) is told what is written, to be kept if the section is left. */
export function ExamplePage({ initial, onWrite, onGenerate, onClose, busy }) {
  const [gen, setGen] = useState(initial);
  const page = useRef(null);
  const back = useRef(null);
  usePageFocus(page, back);
  const set = (key) => (value) => {
    const next = { ...gen, [key]: value };
    setGen(next);
    onWrite(next);
  };
  const onKeyDown = (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    onClose();
  };
  const title = 'Genera un esempio';
  return (
    <div class="text-page example-page" role="dialog" aria-label={title} onKeyDown={onKeyDown} ref={page}>
      <header>
        <Back onClick={onClose} button={back} />
        <h2>{title}</h2>
      </header>
      <div class="card">
        <Count label="Gruppi" min="1" max="200" value={gen.n} onInput={set('n')} />
        <label class="row">
          <span class="stepper-name">Arrivi</span>
          <span class="booking-select">
            <select aria-label="Arrivi" value={gen.mode} onChange={(e) => set('mode')(e.currentTarget.value)}>
              <option value="turni">Due turni (19:30 e 21:30)</option>
              <option value="continuo">Continui dalle 19:15 alle 22:00</option>
            </select>
            <Icon name="chevron-down" />
          </span>
        </label>
        {SHARES.map((label, i) => (
          <Count
            key={label}
            label={label}
            min="0"
            max="100"
            value={gen.m[i]}
            onInput={(v) => set('m')(gen.m.map((old, j) => (j === i ? v : old)))}
          />
        ))}
        <Count label="Variante casuale" min="1" max="9999" value={gen.seed} onInput={set('seed')} />
      </div>
      <div class="text-actions">
        <button type="button" class="pri" onClick={() => onGenerate(gen)} disabled={busy}>
          Genera e sostituisci
        </button>
      </div>
    </div>
  );
}
