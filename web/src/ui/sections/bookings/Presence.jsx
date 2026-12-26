// "Arrivato", "Andato via" and "È ancora qui" of Live, and the warning on a
// group past its time.
import { Glued } from '../../controls/Glued.jsx';
import { hhmm } from '../../../core/format.js';
import { mayArrive } from '../../../evening/livelist.js';
import { arrive, leave, notArrived, sittingBefore, sittingNow, statesNow, stillHere } from '../../actions/presence.js';
import { Icon } from '../../controls/Icon.jsx';
import { ctx, resById, rev } from '../../context.js';
import { presentMinute } from '../../moment.js';
import { groupName } from '../../plan/labels.js';

/**
 * For this long after a mark, or after a sheet has come up or changed, a press
 * is taken for the second of two and does nothing: what was under the finger may
 * have just been replaced.
 */
const QUIET_MS = 500;
let quietUntil = 0;
export const hush = () => (quietUntil = performance.now() + QUIET_MS);

/** about: the id of what names the group, where several buttons say the same. */
function Button({ icon, text, main, about, onClick }) {
  const press = () => {
    if (performance.now() < quietUntil) return;
    hush();
    onClick();
  };
  return (
    <button type="button" class={main ? 'pri' : 'second'} aria-describedby={about} onClick={press}>
      {icon && <Icon name={icon} />}
      {text}
    </button>
  );
}

const together = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : names[0]);

/** A group marked as gone comes back only to a free table. */
function Gone({ id, states }) {
  const names = sittingNow(id, states).map((r) => groupName(r.n));
  if (names.length) return <p class="presence-note">Al suo tavolo ora c’è {together(names)}</p>;
  return <Button icon="rotate-ccw" text="È ancora qui" onClick={() => stillHere(id)} />;
}

/** What "Arrivato" also does, said before it is pressed. */
function Sent({ id, states }) {
  const names = sittingBefore(id, states).map((r) => groupName(r.n));
  if (!names.length) return null;
  return (
    <p class="presence-note">
      {together(names)} {names.length > 1 ? 'risultano andati via' : 'risulta andato via'}
    </p>
  );
}

/** The group and its state when there is something to mark of it, or else null. */
function markable(id, states) {
  const r = resById(id);
  if (!r || presentMinute() === null) return null;
  // Said on the reservation itself: it holds after a reload and on every device.
  if (r.left != null) return { r };
  const row = states.get(id);
  return !row || row.state === 'none' ? null : { r, row };
}

/** The warning on a group past its time. */
export function LateNotice({ id, states }) {
  // Its only prop stays the same while the evening changes.
  void rev.value;
  if (presentMinute() === null || resById(id)?.left != null) return null;
  const row = (states ?? statesNow()).get(id);
  if (row?.state !== 'late') return null;
  return (
    <div class="notice-box" role="status">
      <span class="alert-mark" aria-hidden="true">
        !
      </span>
      <div>
        <b>Doveva liberare alle {hhmm(row.until)}</b>
        {row.next && (
          <p>
            <Glued text={`Qui alle ${hhmm(row.next.at)} arriva ${groupName(row.next.name)}, in ${row.next.people}.`} />
          </p>
        )}
      </div>
    </div>
  );
}

/** The warning and the buttons of the sheet of Live. */
export function Presence({ id }) {
  void rev.value;
  if (presentMinute() === null) return null;
  const states = statesNow();
  const found = markable(id, states);
  if (!found) return null;
  const { r, row } = found;
  if (!row) return <Gone id={id} states={states} />;
  return (
    <>
      <LateNotice id={id} states={states} />
      {r.arr == null ? (
        <>
          {mayArrive(r, presentMinute(), ctx.S.sim) && (
            <>
              <Button main icon="log-in" text="Arrivato" onClick={() => arrive(id)} />
              <Sent id={id} states={states} />
            </>
          )}
          {/* Seated by the clock alone, it may also have left. */}
          {row.state === 'seated' && <Button icon="log-out" text="Andato via" onClick={() => leave(id)} />}
        </>
      ) : (
        <>
          <Button main icon="log-out" text="Andato via" onClick={() => leave(id)} />
          <Button icon="undo-2" text="Non ancora arrivato" onClick={() => notArrived(id)} />
        </>
      )}
    </>
  );
}

/**
 * The one button of a row of the list, and what is said under the row. Who sits,
 * marked or by the clock alone, can only leave: "Arrivato" would move the end of
 * its time. It is in the sheet, with what else it does.
 */
export function rowPresence(id, states, about) {
  const found = markable(id, states);
  if (!found) return {};
  const { r, row } = found;
  const button = (text, act, main) => <Button main={main} text={text} about={about} onClick={() => act(id)} />;
  if (!row) {
    return sittingNow(id, states).length
      ? { note: <Gone id={id} states={states} /> }
      : { button: button('È ancora qui', stillHere) };
  }
  if (r.arr != null || row.state === 'seated' || row.state === 'late') return { button: button('Andato via', leave) };
  if (!mayArrive(r, presentMinute(), ctx.S.sim)) return {};
  return { button: button('Arrivato', arrive, true) };
}
