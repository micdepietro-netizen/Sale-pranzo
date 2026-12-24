// The floating tools of the plan: undo and print, add a table, free zone.
import { useGlass } from '../../controls/glass.js';
import { Icon } from '../../controls/Icon.jsx';
import { printLayout } from '../../actions/print.jsx';
import { ask } from '../../controls/Confirm.jsx';
import { canUndo, rev, undo, undoDrops } from '../../context.js';
import { busy, mode, road, sheet } from '../../view.js';

function Tool({ icon, label, ...rest }) {
  return (
    <button type="button" aria-label={label} title={label} {...rest}>
      <Icon name={icon} />
    </button>
  );
}

/** "Annulla", which asks first when it would drop changes to the reservations. */
async function goBack() {
  const lost = undoDrops();
  if (lost) {
    const title = lost.name === undefined ? 'Torni all’elenco di prima?' : `Torni alla serata «${lost.name}»?`;
    const text = 'Le modifiche alle prenotazioni fatte dopo si perdono.';
    if (!(await ask({ title, text, action: 'Torna indietro' }))) return;
  }
  undo();
}

export function Undo() {
  const glass = useGlass();
  void rev.value;
  return (
    <div class="glass capsule tools undo" ref={glass}>
      <Tool icon="undo-2" label="Annulla" disabled={!canUndo.value || !!busy.value} onClick={goBack} />
      <Tool icon="printer" label="Stampa" disabled={!!busy.value} onClick={printLayout} />
    </div>
  );
}

const MODES = [
  { id: 'add', icon: 'plus', label: 'Aggiungi tavolo', hint: 'Tocca la pianta…' },
  { id: 'zone', icon: 'square-dashed', label: 'Zona libera', hint: 'Trascina sulla pianta…' },
];

export function Tools({ children }) {
  const glass = useGlass();
  const active = MODES.find((m) => m.id === mode.value);
  return (
    <div class="dock" inert={sheet.value}>
      <div class="glass capsule tools" role="group" aria-label="Strumenti" ref={glass}>
        {MODES.map((m) => (
          <Tool
            key={m.id}
            icon={m.icon}
            label={m.label}
            aria-pressed={mode.value === m.id ? 'true' : 'false'}
            disabled={!!busy.value}
            onClick={() => (mode.value = mode.value === m.id ? null : m.id)}
          />
        ))}
        <Tool
          icon="road"
          label="Mostra passaggi e distanze"
          aria-pressed={road.value ? 'true' : 'false'}
          disabled={!!busy.value}
          onClick={() => (road.value = !road.value)}
        />
      </div>
      {children}
      {/* Always there, so that screen readers hear the change. */}
      <p class="hint" role="status">
        {active && <span>{active.hint}</span>}
      </p>
    </div>
  );
}
