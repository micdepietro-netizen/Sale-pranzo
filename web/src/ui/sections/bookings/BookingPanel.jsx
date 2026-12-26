// Every field of the touched reservation.
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { ROOMS } from '../../../plan/rooms.js';
import { flushCount, seeInPlan, setCount, setField, tablesOf } from '../../actions/bookings.js';
import { ask } from '../../controls/Confirm.jsx';
import { Icon } from '../../controls/Icon.jsx';
import { Panel } from '../../controls/Panel.jsx';
import { Segmented } from '../../controls/Segmented.jsx';
import { Stepper } from '../../controls/Stepper.jsx';
import { ctx, resById } from '../../context.js';
import { busy, wide } from '../../view.js';
import { groupName, peopleText } from '../../plan/labels.js';
import { picture } from '../plan/TablePanel.jsx';
import { written } from '../../actions/seating.js';
import { markClass } from './BookingRow.jsx';
import { LateNotice } from './Presence.jsx';
import { TableAnswer } from './TableAnswer.jsx';

const SHAPES = [
  ['A', 'Auto', 'layout-grid'],
  ['I', 'In linea', picture('I')],
  ['L', 'A L', picture('L')],
  ['U', 'A U', picture('U')],
];

/**
 * A field that saves only what the person wrote in it, and otherwise shows the
 * saved value, which read() gives: another device may change it meanwhile.
 */
function Field({ value, read, onSave, inputRef, ...rest }) {
  const own = useRef(null);
  const input = inputRef ?? own;
  const written = useRef(false);
  useLayoutEffect(() => {
    if (input.current !== document.activeElement) input.current.value = value;
  }, [value]);
  const save = () => {
    if (!written.current) return;
    written.current = false;
    const typed = input.current.value.trim();
    if (typed) onSave(typed);
    // "Clear" in Android's time picker leaves the focus here, and no blur follows.
    else if (rest.type === 'time') input.current.value = read();
  };
  const leave = () => {
    save();
    input.current.value = read();
  };
  return <input ref={input} onInput={() => (written.current = true)} onChange={save} onBlur={leave} {...rest} />;
}

function Choice({ label, value, options, onChange }) {
  return (
    <label class="row">
      <span class="stepper-name">{label}</span>
      <span class="booking-select">
        <select aria-label={label} value={value} onChange={(e) => onChange(e.currentTarget.value)}>
          {options.map(([v, text]) => (
            <option key={v} value={v}>
              {text}
            </option>
          ))}
        </select>
        <Icon name="chevron-down" />
      </span>
    </label>
  );
}

function Counter({ name, text, value, min, max, step = 1, less, more, onChange }) {
  const to = (next) => onChange(Math.max(min, Math.min(max, next)));
  return (
    <div class="row">
      <span class="stepper-name" aria-hidden="true">
        {name}
      </span>
      <Stepper
        label={name}
        text={text}
        less={less}
        more={more}
        onLess={value > min ? () => to(value - step) : undefined}
        onMore={value < max ? () => to(value + step) : undefined}
        repeat
        onRelease={flushCount}
      />
    </div>
  );
}

const duration = (d) => [d >= 60 && `${Math.floor(d / 60)} h`, d % 60 && `${d % 60} min`].filter(Boolean).join(' ');

async function confirmRemove(id, onRemove) {
  const r = resById(id);
  const yes = await ask({
    title: 'Eliminare la prenotazione?',
    text: `${groupName(r.n)}, ${peopleText(r.p)} alle ${r.t}.`,
    action: 'Elimina',
    danger: true,
  });
  if (yes) onRemove(id);
}

/**
 * visit is the same object until the panel is closed or shows another booking:
 * what is written meanwhile goes back with one "Annulla".
 * open is the panel signal's value; row() is the row of this reservation in the
 * list. A new open.select puts the cursor in the name.
 */
export function BookingPanel({ booking: r, visit, state, open, row, onClose, onRemove, onCover }) {
  const name = useRef(null);
  // What changes the table it needs is noted: the booking is then saved on leaving.
  const note = (key, value) => key !== 'n' && resById(r.id)?.[key] !== value && written.add(r.id);
  // A booking just added is not a change of one: it stays out of "Annulla".
  const step = open.select ? undefined : visit;
  const set = (key) => (value) => {
    note(key, value);
    setField(r.id, key, value, step);
  };
  const count = (key) => (value) => {
    note(key, value);
    setCount(r.id, key, value, step);
  };
  // A booking just added is saved too, with what it starts with.
  useLayoutEffect(() => {
    if (open.select) written.add(r.id);
  }, [open.select]);
  const saved = (key) => () => String(resById(r.id)?.[key] ?? '');
  const own = tablesOf(r, ctx.S.tables);

  // The panel gives the focus back to where it was when it opened: its row.
  useLayoutEffect(() => row()?.focus({ preventScroll: true }), [open.focus]);
  useEffect(() => {
    if (!open.select) return;
    // After the panel, which takes the focus when it opens.
    queueMicrotask(() => {
      name.current?.focus({ preventScroll: true });
      name.current?.select();
    });
  }, [open.select]);
  // The keyboard takes height away: keep the field being written in sight.
  useEffect(() => {
    const show = () => {
      const active = document.activeElement;
      if (active?.matches('.panel input, .panel select')) active.scrollIntoView({ block: 'nearest' });
    };
    addEventListener('resize', show);
    return () => removeEventListener('resize', show);
  }, []);

  // On a phone the sheet keeps the height it opened with: what the answer adds
  // goes under the fold, and nothing above it moves.
  const content = useRef(null);
  const sheet = !wide.value;
  useLayoutEffect(() => {
    if (!sheet) return;
    const panel = content.current.closest('.panel');
    panel.style.height = `${panel.offsetHeight}px`;
    return () => (panel.style.height = '');
  }, [r.id, sheet]);

  const people = +r.p;
  const tables = +r.tv || 1;
  return (
    <Panel
      title={groupName(r.n)}
      heading={
        <h2>
          <Field
            key={r.id}
            type="text"
            class="booking-name"
            aria-label="Nome"
            autocomplete="off"
            enterkeyhint="done"
            value={String(r.n)}
            read={saved('n')}
            onSave={set('n')}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            inputRef={name}
          />
        </h2>
      }
      subtitle={`${people} ${people === 1 ? 'persona' : 'persone'} alle ${r.t}`}
      badge={
        <span class={'badge booking-badge ' + markClass(state)} aria-hidden="true">
          {state.state === 'table' ? state.mark : <Icon name="triangle-alert" />}
        </span>
      }
      onClose={onClose}
      focus={open.focus}
      fallback={row}
      onCover={onCover}
      disabled={!!busy.value}
    >
      <div class="panel-content booking-content" key={r.id} ref={content}>
        <LateNotice id={r.id} />
        <div class="card">
          <Counter
            name="Persone"
            text={String(people)}
            value={people}
            min={1}
            max={60}
            less="Una persona in meno"
            more="Una persona in più"
            onChange={count('p')}
          />
          <label class="row">
            <span class="stepper-name">Ora di arrivo</span>
            <span class="pill">
              <Field type="time" aria-label="Ora di arrivo" value={r.t} read={saved('t')} onSave={set('t')} />
            </span>
          </label>
          <TableAnswer booking={r} visit={visit} onTime={set('t')} />
          <Counter
            name="Durata"
            text={duration(+r.d)}
            value={+r.d}
            min={15}
            max={300}
            step={5}
            less="Durata più breve"
            more="Durata più lunga"
            onChange={count('d')}
          />
          <Counter
            name="Divisi su"
            text={`${tables} ${tables === 1 ? 'tavolo' : 'tavoli'}`}
            value={tables}
            min={1}
            max={6}
            less="Un tavolo in meno"
            more="Un tavolo in più"
            onChange={count('tv')}
          />
        </div>
        <Segmented label="Forma del tavolo" options={SHAPES} value={r.sh || 'A'} onChange={set('sh')} />
        <div class="card">
          <Choice
            label="Sala"
            value={r.r || ''}
            options={[['', 'Qualsiasi'], ...ROOMS.map((R) => [R.k, R.name])]}
            onChange={set('r')}
          />
          <Choice
            label="Capotavola"
            value={r.cap || ''}
            options={[
              ['', 'Come impostato'],
              ['si', 'Sì'],
              ['no', 'No'],
            ]}
            onChange={set('cap')}
          />
        </div>
        <div class="actions">
          <button type="button" disabled={!own.length} onClick={() => seeInPlan(own[0])}>
            <Icon name="map" />
            Vedi in pianta
          </button>
          <button type="button" class="delete" onClick={() => confirmRemove(r.id, onRemove)}>
            <Icon name="trash-2" />
            Elimina
          </button>
        </div>
      </div>
    </Panel>
  );
}
