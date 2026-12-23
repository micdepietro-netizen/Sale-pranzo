// The random example: today's fields, on a page of their own.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../../controls/Icon.jsx';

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

export function ExamplePage({ initial, onGenerate, onClose }) {
  const [gen, setGen] = useState(initial);
  const back = useRef(null);
  useEffect(() => {
    const opener = document.activeElement;
    back.current.focus({ preventScroll: true });
    return () => opener?.isConnected && opener.focus({ preventScroll: true });
  }, []);
  const set = (key) => (value) => setGen((old) => ({ ...old, [key]: value }));
  const onKeyDown = (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    onClose();
  };
  const title = 'Genera un esempio';
  return (
    <div class="text-page example-page" role="dialog" aria-label={title} onKeyDown={onKeyDown}>
      <header>
        <button type="button" class="round" aria-label="Indietro" onClick={onClose} ref={back}>
          <Icon name="chevron-left" />
        </button>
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
        <button type="button" class="act" onClick={() => onGenerate(gen)}>
          Genera e sostituisci
        </button>
      </div>
    </div>
  );
}
