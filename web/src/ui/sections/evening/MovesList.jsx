// "Spostamenti": the moves of the evening in order of time.
import { glued, hhmm } from '../../../core/format.js';
import { BRING } from '../../../evening/movelist.js';
import { Icon } from '../../controls/Icon.jsx';
import { peopleText } from '../../plan/labels.js';
import { keyOf, markDone, takeBack } from './movesData.js';

/** "8 persone alle 21:45 · 1 tavolo da spostare" */
function about({ kind, groups, modules }) {
  const people = groups.reduce((sum, g) => sum + g.people, 0);
  return [
    groups.length > 0 && `${peopleText(people)} alle ${hhmm(groups[0].arrival)}`,
    modules > 0 &&
      (kind === 'bring'
        ? BRING.count(modules)
        : modules === 1
          ? '1 tavolo da spostare'
          : `${modules} tavoli da spostare`),
  ]
    .filter(Boolean)
    .map(glued);
}

/** What a waiter has to know before pressing "Fatto". */
export function Warnings({ entry }) {
  if (entry.done) return null;
  const { coming, occupied, blocked } = entry;
  // Before its time a group at the table is no problem yet.
  const early = entry.in > 0;
  return (
    <>
      {occupied.map((o) => (
        <p key={o.id} class="move-note">
          ATTENZIONE: {o.table} risulta occupato da {o.name}
        </p>
      ))}
      {coming && <p class={early ? 'move-note early' : 'move-note'}>{coming}</p>}
      {blocked > 0 && (
        <p class="move-note">
          {blocked === 1 ? 'Un tavolo non ha la strada libera.' : `${blocked} tavoli non hanno la strada libera.`}
        </p>
      )}
    </>
  );
}

/** main: the main button of the screen; the later moves have a quiet one. */
export function DoneButton({ entry, main, onDone }) {
  // Done by an arrival: no mark to take back.
  if (entry.used) return null;
  if (entry.done) {
    return (
      <button type="button" class="move-undo" aria-label={`Non fatto: ${entry.title}`} onClick={() => takeBack(entry)}>
        Non fatto
      </button>
    );
  }
  return (
    <button
      type="button"
      class={main ? 'pri' : 'move-done'}
      aria-label={`Fatto: ${entry.title}`}
      onClick={() => {
        markDone(entry);
        onDone?.();
      }}
    >
      <Icon name="check" />
      Fatto
    </button>
  );
}

function When({ entry, next }) {
  if (entry.done) {
    return (
      <span class="move-when">
        <Icon name="check" />
        <small>fatto</small>
      </span>
    );
  }
  // Without a present minute, as on another day, there is nothing to count from.
  const left = entry.in === 0 ? 'adesso' : `tra ${entry.in} min`;
  return (
    <span class="move-when">
      <b>{hhmm(entry.at)}</b>
      {entry.late ? <small>ancora da fare</small> : next && entry.in !== null && <small>{left}</small>}
    </span>
  );
}

export function MovesList({ entries, shown, onShow }) {
  const moves = entries.filter((e) => e.kind !== 'setup');
  const next = moves.find((e) => !e.done);
  return (
    <div class="moves">
      <ul aria-label="Spostamenti">
        {entries.map((entry) => {
          if (entry.kind === 'setup') {
            return (
              <li key="setup" class={'move' + (entry.done ? ' done' : '')}>
                <div class="move-line">
                  <When entry={{ ...entry, late: false }} />
                  <span class="move-what">
                    <b>{entry.title}</b>
                    <small>{entry.detail}</small>
                  </span>
                </div>
              </li>
            );
          }
          const key = keyOf(entry);
          return (
            <li key={key} class={`move${entry.done ? ' done' : ''}${entry === next ? ' next' : ''}`}>
              <button type="button" class="move-line" aria-pressed={key === shown} onClick={() => onShow(key)}>
                <When entry={entry} next={entry === next} />
                <span class="move-what">
                  <b>{entry.title}</b>
                  <small>
                    {/* One line each; the dot is only read aloud. */}
                    {about(entry).map((part, i) => (
                      <span key={part} class="move-part">
                        {i > 0 && <span class="sr-only"> · </span>}
                        {part}
                      </span>
                    ))}
                  </small>
                </span>
                <Icon name="chevron-right" />
              </button>
              {/* The card of the move shown has them already. */}
              {key !== shown && (
                <div class="move-foot">
                  <Warnings entry={entry} />
                  <DoneButton entry={entry} main={entry === next} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!moves.length && (
        <div class="empty">
          <p class="empty-title">Nessun tavolo da spostare</p>
        </div>
      )}
    </div>
  );
}
