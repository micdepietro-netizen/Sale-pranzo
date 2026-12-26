// The time in the capsule of Pianta.
import { hhmm } from '../../../core/format.js';
import { pickedMinute, presentMinute, shownMinute } from '../../moment.js';
import { timeOpen } from '../../view.js';

/** onToggle opens or closes the chart. A chosen time is dark when there is a present to differ from. */
export function TimePill({ onToggle }) {
  const present = presentMinute();
  const at = shownMinute();
  const adesso = present !== null && pickedMinute() === null;
  const open = timeOpen.value;
  return (
    <button
      type="button"
      class={present !== null && !adesso ? 'time-pill dark' : 'time-pill'}
      aria-expanded={open ? 'true' : 'false'}
      onClick={onToggle}
    >
      <b>{hhmm(at)}</b>
      <span class="sr-only">, {adesso ? 'adesso' : 'scelta'}</span>
    </button>
  );
}
