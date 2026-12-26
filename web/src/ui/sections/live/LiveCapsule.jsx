// The evening, the present minute and who is late at the top of the plan of Live,
// as in Pianta but for what a waiter has no use for: a touch on the dot leads to
// the table.
import { hhmm } from '../../../core/format.js';
import { ctx, rev } from '../../context.js';
import { isTimed, presentMinute } from '../../moment.js';
import { lateNow } from '../../plan/useProblems.js';
import { Glass, ProblemDot } from '../plan/EveningCapsule.jsx';

/** at: the minute the plan shows. onShow gets the tables of the late groups. */
export function LiveCapsule({ at, onShow }) {
  void rev.value;
  const late = lateNow();
  const timed = isTimed(ctx.S);
  let text = '';
  if (late.length) text = late.length > 1 ? `${late.length} in ritardo` : late[0].short;
  return (
    <>
      <Glass class={timed ? 'glass capsule name-capsule' : 'glass capsule evening-name'}>
        <div class="evening-name">
          <span class="evening-title">
            <b>{ctx.S.name}</b>
          </span>
        </div>
        {timed && (
          <div class="time-pill">
            <b>{hhmm(at)}</b>
            <span class="sr-only">, {presentMinute() === null ? 'scelta' : 'adesso'}</span>
          </div>
        )}
      </Glass>
      <ProblemDot
        count={late.length}
        label={text}
        onClick={late.length ? () => onShow(late.flatMap((p) => p.tables)) : undefined}
      />
      <p class="sr-only" role="status">
        {text}
      </p>
    </>
  );
}
