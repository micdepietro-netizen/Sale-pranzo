// What the list of the reservations and that of Live show of each group.
import { bookingState, timedState } from '../../actions/bookings.js';
import { statesNow } from '../../actions/presence.js';
import { answerOf } from '../../actions/seating.js';
import { ctx } from '../../context.js';
import { isTimed } from '../../moment.js';

/** The mark and the second line of every reservation, as the list shows them. */
export function listStates() {
  // With a date or times, each row says where the group is at the present minute.
  const rowsNow = isTimed(ctx.S) ? statesNow() : null;
  const stateOf = (r, k) => {
    const state = rowsNow ? timedState(r, rowsNow.get(r.id), ctx) : bookingState(r, k, ctx);
    const said = answerOf(r.id);
    // No "!" while there is a place that it gets when it is left.
    if (said === 'free' && state.state === 'lost') return { ...state, state: 'none', mark: '', note: 'senza tavolo' };
    if (said !== 'misfit') return state;
    return { ...state, unfit: true, note: 'il suo tavolo non va più bene' };
  };
  return new Map(ctx.S.res.map((r, k) => [r, stateOf(r, k)]));
}
