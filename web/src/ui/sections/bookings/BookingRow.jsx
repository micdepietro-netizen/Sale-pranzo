// A reservation in the list: its table, name, times and people.
import { Icon } from '../../controls/Icon.jsx';
import { groupName } from '../../plan/labels.js';

const ROOM_CLASSES = ['saletta', 'rettangolare', 'quadrata'];

/** The class of the square: the room of the table, or why there is none. */
export const markClass = ({ state, room, late }) =>
  late ? 'late' : state === 'table' ? (ROOM_CLASSES[room] ?? 'outside') : state;

const SPOKEN = { lost: 'senza posto', none: 'da disporre' };

/** The table of a group, or the red triangle when it has none. The words are only heard. */
export function Mark({ state }) {
  const said = SPOKEN[state.state];
  return (
    <span class={'booking-mark ' + markClass(state)}>
      {said ? (
        <>
          <Icon name="triangle-alert" />
          <span class="sr-only">
            {state.mark} {said}
          </span>
        </>
      ) : (
        state.mark
      )}
    </span>
  );
}

export function BookingRow({ booking: r, state, selected, onOpen, rowRef }) {
  return (
    <li>
      <button
        type="button"
        class="booking-row"
        aria-current={selected ? 'true' : undefined}
        onClick={onOpen}
        ref={rowRef}
      >
        <Mark state={state} />
        <span class="booking-text">
          <b class={String(r.n ?? '').trim() ? undefined : 'unnamed'}>{groupName(r.n)}</b>
          <small class={state.state === 'lost' || state.unfit || state.late ? 'lost' : undefined}>{state.note}</small>
        </span>
        <strong>
          {r.p}
          <span class="sr-only"> {+r.p === 1 ? 'persona' : 'persone'}</span>
        </strong>
      </button>
    </li>
  );
}
