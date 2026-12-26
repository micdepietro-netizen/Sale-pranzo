// The move shown on the plan: its sentences, "Fatto", and the way to the others.
import { hhmm } from '../../../core/format.js';
import { useGlass } from '../../controls/glass.js';
import { Icon } from '../../controls/Icon.jsx';
import { DoneButton, Warnings } from './MovesList.jsx';
import { keyOf } from './movesData.js';

/** "Il primo di 2 da fare", or what else the move is. */
function place(entry, entries) {
  if (entry.done) return 'Fatto';
  const todo = entries.filter((e) => e.kind !== 'setup' && !e.done);
  const n = todo.indexOf(entry) + 1;
  const which = n === 1 ? `Il primo di ${todo.length}` : `${n} di ${todo.length}`;
  const late = entry.late ? ', ancora da fare' : '';
  return todo.length === 1 ? `L’unico da fare${late}` : `${which} da fare${late}`;
}

export function MoveCard({ entry, entries, onShow, cardRef }) {
  const glass = useGlass();
  const moves = entries.filter((e) => e.kind !== 'setup');
  const at = moves.indexOf(entry);
  const step = (by, label, icon) => (
    <button
      type="button"
      class="round"
      aria-label={label}
      disabled={!moves[at + by]}
      onClick={() => onShow(keyOf(moves[at + by]))}
    >
      <Icon name={icon} />
    </button>
  );
  return (
    <div
      class="glass sheet move-card"
      role="group"
      aria-label="Spostamento"
      ref={(e) => {
        cardRef.current = e;
        glass.current = e;
      }}
    >
      <header>
        {step(-1, 'Spostamento precedente', 'chevron-left')}
        <p>
          <b>{hhmm(entry.at)}</b>
          <small>{place(entry, entries)}</small>
        </p>
        {step(1, 'Spostamento successivo', 'chevron-right')}
      </header>
      {/* Another move starts from its title. */}
      <div key={keyOf(entry)} class="move-text">
        <h3>{entry.title}</h3>
        <ol>
          {entry.moves.map(({ n, text }) => (
            <li key={n}>
              <span aria-hidden="true">{n}</span>
              {text}
            </li>
          ))}
        </ol>
        <Warnings entry={entry} />
      </div>
      <DoneButton entry={entry} main />
    </div>
  );
}
