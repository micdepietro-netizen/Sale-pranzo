// The groups of the evening by what a waiter has to do with them.
import { useLayoutEffect, useRef } from 'preact/hooks';
import { hhmm } from '../../../core/format.js';
import { liveList } from '../../../evening/livelist.js';
import { seatedByRoom } from '../../../evening/states.js';
import { statesNow } from '../../actions/presence.js';
import { ctx, env, rev } from '../../context.js';
import { eveningNow, presentMinute } from '../../moment.js';
import { groupName, peopleText } from '../../plan/labels.js';
import { busy, wide } from '../../view.js';
import { Mark } from '../bookings/BookingRow.jsx';
import { listStates } from '../bookings/listStates.js';
import { rowPresence } from '../bookings/Presence.jsx';

const PARTS = [
  ['late', 'In ritardo'],
  ['due', 'Da arrivare'],
  ['seated', 'Seduti'],
  ['gone', 'Andati via'],
];

/** "21:10, 85 seduti", or nothing for an evening that is not the one of now. */
export function liveSummary() {
  const now = presentMinute();
  if (now === null) return undefined;
  const { S } = ctx;
  const options = { at: now, now, evening: eveningNow() };
  const seated = seatedByRoom(S.tables, S.res, env(), S.sim, options).reduce((sum, r) => sum + r.seated, 0);
  return `${hhmm(now)}, ${seated} ${seated === 1 ? 'seduto' : 'seduti'}`;
}

/** The second line in its phrases, the only places where it may break: who, then when. */
function said(part, r, row) {
  const people = peopleText(r.p);
  if (part === 'due') return [people, ' ', `alle ${r.t}`];
  if (row.until === null) return [people];
  if (part === 'gone') return [people, ', ', `andato via alle ${hhmm(row.at)}`];
  return [people, ', ', `fino alle ${hhmm(row.until)}`];
}

function LiveRow({ part, booking: r, state, states }) {
  const id = 'live-group-' + r.id;
  const { button, note } = states ? rowPresence(r.id, states, id, wide.value) : {};
  const [who, between, when] = said(part, r, states?.get(r.id));
  return (
    <li>
      <div class="booking-row">
        <Mark state={state} />
        <span class="booking-text">
          <b id={id} class={String(r.n ?? '').trim() ? undefined : 'unnamed'}>
            {groupName(r.n)}
          </b>
          <small class={part === 'late' ? 'lost' : undefined}>
            <span>{who}</span>
            {when && (
              <>
                <i>{between}</i>
                <span class={between === ' ' ? undefined : 'until'}>
                  {when.slice(0, when.indexOf('alle '))}
                  {/* The time never alone on a line. */}
                  <span class="unbroken">{when.slice(when.indexOf('alle '))}</span>
                </span>
              </>
            )}
          </small>
        </span>
        {button}
      </div>
      {note}
    </li>
  );
}

/**
 * A button pressed with the keys may leave with its row: the focus stays at that
 * place of the list.
 */
function useKeptPlace() {
  const list = useRef(null);
  const at = useRef(null);
  const buttons = () => [...list.current.querySelectorAll('button')];
  useLayoutEffect(() => {
    if (at.current === null || list.current.contains(document.activeElement)) return;
    const all = buttons();
    all[Math.min(at.current, all.length - 1)]?.focus();
    at.current = null;
  });
  // Only a press of the keys has no count of clicks.
  const onClickCapture = (e) => (at.current = e.detail === 0 ? buttons().indexOf(e.target.closest('button')) : null);
  return { ref: list, onClickCapture };
}

export function LiveList() {
  // Without props, only this says that the evening has changed.
  void rev.value;
  const { S } = ctx;
  const states = presentMinute() === null ? null : statesNow();
  const list = liveList(S.res, states, S.sim);
  const marks = listStates();
  const kept = useKeptPlace();
  if (!S.res.length) {
    return (
      <div class="empty bookings-empty">
        <p class="empty-title">Nessuna prenotazione</p>
      </div>
    );
  }
  return (
    <fieldset class="live-groups" disabled={!!busy.value} {...kept}>
      {PARTS.filter(([part]) => list[part].length).map(([part, title]) => (
        <section key={part} aria-label={title}>
          <header class="bookings-time">
            <h2>{title}</h2>
            <span>
              {list[part].length} {list[part].length === 1 ? 'gruppo' : 'gruppi'}
            </span>
          </header>
          <ul class="bookings-card">
            {list[part].map((r) => (
              <LiveRow key={r.id} part={part} booking={r} state={marks.get(r)} states={states} />
            ))}
          </ul>
        </section>
      ))}
    </fieldset>
  );
}
