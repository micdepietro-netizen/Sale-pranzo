// Date and name of an evening: of a new one, or of the open one.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../../controls/Icon.jsx';
import { busy } from '../../view.js';
import { dateOf, fullDay, proposedName } from './dates.js';

/** The date as a button; the calendar of the device is under the finger. */
function DateField({ value, onInput }) {
  return (
    <label class="evening-date">
      <Icon name="calendar-days" />
      <span>{value ? fullDay(value) : 'Scegli'}</span>
      <input
        type="date"
        aria-label="Data"
        value={value ?? ''}
        onClick={(e) => {
          try {
            e.currentTarget.showPicker();
          } catch {
            // Without it the field opens its own way, or is typed in.
          }
        }}
        // A field emptied keeps the date it had.
        onInput={(e) => e.currentTarget.value && onInput(e.currentTarget.value)}
      />
    </label>
  );
}

/**
 * current: {name, date} of the open evening, or nothing for a new one, whose
 * date starts from today and gives the name while the person has written none.
 * names: those taken. onDone(name, date); onCancel().
 */
export function EveningCard({ current, names, onDone, onCancel }) {
  // Only what the person chose is held: the rest follows the open evening, which
  // another device may change while the card is there.
  const [picked, setPicked] = useState(null);
  const [typed, setTyped] = useState(null);
  const [today] = useState(() => dateOf(new Date()));
  const date = picked ?? (current ? current.date : today);
  const [working, setWorking] = useState(false);
  const card = useRef(null);
  const proposed = current ? current.name : proposedName(date, names);
  const name = typed ?? proposed;
  const title = current ? 'Serata aperta' : 'Nuova serata';
  // Where the person was is gone: not on a field, a phone would raise its keyboard.
  useEffect(() => card.current.focus({ preventScroll: true }), []);

  const onSubmit = async (e) => {
    e.preventDefault();
    if (working) return;
    setWorking(true);
    // An open evening with its name emptied saves nothing, as "Salva" does.
    await onDone(current || name.trim() ? name : proposed, current ? (picked ?? undefined) : date);
    setWorking(false);
  };

  return (
    <form
      class="card evening-card"
      aria-label={title}
      ref={card}
      tabIndex={-1}
      onSubmit={onSubmit}
      onKeyDown={(e) => e.key === 'Escape' && onCancel()}
    >
      <h3>{title}</h3>
      <div class="evening-field">
        <span>Data</span>
        <DateField value={date} onInput={setPicked} />
      </div>
      <label class="evening-field">
        <span>Nome</span>
        <input
          type="text"
          value={name}
          placeholder={proposed}
          onInput={(e) => setTyped(e.currentTarget.value)}
          onBlur={() => !current && typed?.trim() === '' && setTyped(null)}
        />
      </label>
      <p class="more-hint">
        {current
          ? 'Con un altro nome ne salva una copia.'
          : 'Parte senza prenotazioni, con le impostazioni di questa serata.'}
      </p>
      <div class="evening-card-actions">
        <button type="button" class="second" onClick={onCancel}>
          Annulla
        </button>
        <button type="submit" class="pri" disabled={!!busy.value || working}>
          {current ? 'Salva' : 'Crea la serata'}
        </button>
      </div>
    </form>
  );
}
