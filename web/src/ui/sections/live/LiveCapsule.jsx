// The evening and the present minute at the top of the plan of Live, as in Pianta
// but for what a waiter has no use for: only who is late is said, and a touch
// leads to the table.
import { hhmm } from '../../../core/format.js';
import { ctx, rev } from '../../context.js';
import { connectionNote } from '../../live/state.js';
import { isTimed, presentMinute } from '../../moment.js';
import { lateNow } from '../../plan/useProblems.js';
import { Glass, otherDay } from '../plan/EveningCapsule.jsx';

/** at: the minute the plan shows. onShow gets the tables of the late groups. */
export function LiveCapsule({ at, onShow }) {
  void rev.value;
  const late = lateNow();
  const timed = isTimed(ctx.S);
  const note = connectionNote() || otherDay(ctx.S.sim.date);
  let text = note;
  if (late.length) text = late.length > 1 ? `${late.length} in ritardo` : late[0].short;
  const lines = (
    <>
      <span class="evening-title">
        <b>{ctx.S.name}</b>
      </span>
      {text && (
        <span class={'evening-state ' + (late.length ? 'bad' : 'note')}>
          {late.length > 0 && (
            <i class="mark" aria-hidden="true">
              !
            </i>
          )}
          <span>{text}</span>
        </span>
      )}
    </>
  );
  return (
    <>
      <Glass class={timed ? 'glass capsule name-capsule' : 'glass capsule evening-name'}>
        {late.length ? (
          <button type="button" class="evening-name" onClick={() => onShow(late.flatMap((p) => p.tables))}>
            {lines}
          </button>
        ) : (
          <div class="evening-name">{lines}</div>
        )}
        {timed && (
          <div class="time-pill">
            <b>{hhmm(at)}</b>
            <small>{presentMinute() === null ? 'scelta' : 'adesso'}</small>
          </div>
        )}
      </Glass>
      <p class="sr-only" role="status">
        {text}
      </p>
    </>
  );
}
