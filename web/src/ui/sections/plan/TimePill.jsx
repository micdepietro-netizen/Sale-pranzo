// The time in the capsule of Pianta, and the button that goes back to now.
import { hhmm } from '../../../core/format.js';
import { Icon } from '../../controls/Icon.jsx';
import { followPresent, pickedMinute, presentMinute, shownMinute } from '../../moment.js';
import { timeOpen } from '../../view.js';

/** onToggle opens or closes the chart. A chosen time is dark when there is a present to differ from. */
export function TimePill({ onToggle }) {
  const present = presentMinute();
  const at = shownMinute();
  const adesso = present !== null && pickedMinute() === null;
  const open = timeOpen.value;
  return (
    <>
      <button
        type="button"
        class={present !== null && !adesso ? 'time-pill dark' : 'time-pill'}
        aria-expanded={open ? 'true' : 'false'}
        onClick={onToggle}
      >
        <b>{hhmm(at)}</b>
        <span class="sr-only">, {adesso ? 'adesso' : 'scelta'}</span>
      </button>
      {/* The open chart has its own. */}
      {present !== null && !adesso && !open && (
        <button
          type="button"
          class="time-back"
          aria-label={'Torna ad adesso, ' + hhmm(present)}
          onClick={followPresent}
        >
          <Icon name="rotate-ccw" />
          <small>{hhmm(present)}</small>
        </button>
      )}
    </>
  );
}
