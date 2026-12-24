// Before something that leaves behind the changes not yet sent.
import { ask } from '../../controls/Confirm.jsx';
import { waitingCount } from '../../live/connection.js';
import { live } from '../../live/state.js';

/** Asks, only when some changes would be dropped; false to stay. */
export async function mayDrop(action) {
  const n = await waitingCount();
  if (!n) return true;
  const one = n === 1;
  return ask({
    title: one ? 'Hai una modifica non ancora inviata' : `Hai ${n} modifiche non ancora inviate`,
    text: one ? 'Gli altri non la vedranno.' : 'Gli altri non le vedranno.',
    action,
  });
}

/** Loading another copy of the page now would leave changes behind. */
export const stillSending = async () => !!live.session?.unsent || (await waitingCount()) > 0;

export const STILL_SENDING = 'Modifiche ancora in invio: riprova tra un momento.';
