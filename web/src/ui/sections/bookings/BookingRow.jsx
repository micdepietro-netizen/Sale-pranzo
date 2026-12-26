// A reservation in the list: its table, name, times and people.
import { glued } from '../../../core/format.js';
import { groupName } from '../../plan/labels.js';

const ROOM_CLASSES = ['saletta', 'rettangolare', 'quadrata'];

/** The square with the table, red with "!" without one, gray before arranging. */
export const markClass = ({ state, room, late }) =>
  late ? 'late' : state === 'table' ? (ROOM_CLASSES[room] ?? 'outside') : state;

const SPOKEN = { lost: 'senza posto', none: 'da disporre' };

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
        <span class={'booking-mark ' + markClass(state)}>
          {state.mark}
          {SPOKEN[state.state] && <span class="sr-only"> {SPOKEN[state.state]}</span>}
        </span>
        <span class="booking-text">
          <b class={String(r.n ?? '').trim() ? undefined : 'unnamed'}>{groupName(r.n)}</b>
          <small class={state.state === 'lost' || state.unfit || state.late ? 'lost' : undefined}>{glued(state.note)}</small>
        </span>
        <strong>
          {r.p}
          <span class="sr-only"> {+r.p === 1 ? 'persona' : 'persone'}</span>
        </strong>
      </button>
    </li>
  );
}
