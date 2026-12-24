// "Arrivato" and "Andato via", and the warning on a group past its time.
import { hhmm } from '../../../core/format.js';
import { arrive, leave, sittingBefore, sittingNow, statesNow, stillHere } from '../../actions/presence.js';
import { Icon } from '../../controls/Icon.jsx';
import { resById, rev } from '../../context.js';
import { presentMinute } from '../../moment.js';
import { groupName } from '../../plan/labels.js';

function Button({ icon, text, main, onClick }) {
  return (
    <button type="button" class={main ? 'pri presence-main' : 'presence-other'} onClick={onClick}>
      <Icon name={icon} />
      {text}
    </button>
  );
}

const together = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : names[0]);

/** A group marked as gone comes back only to a free table. */
function Gone({ id }) {
  const names = sittingNow(id).map((r) => groupName(r.n));
  if (names.length) return <p class="presence-note">Al suo tavolo ora c’è {together(names)}</p>;
  return <Button icon="rotate-ccw" text="È ancora qui" onClick={() => stillHere(id)} />;
}

/** What "Arrivato" also does, said before it is pressed. */
function Sent({ id }) {
  const names = sittingBefore(id).map((r) => groupName(r.n));
  if (!names.length) return null;
  return (
    <p class="presence-note">
      {together(names)} {names.length > 1 ? 'risultano andati via' : 'risulta andato via'}
    </p>
  );
}

export function Presence({ id }) {
  // Its only prop stays the same while the evening changes.
  void rev.value;
  const r = resById(id);
  if (!r || presentMinute() === null) return null;
  // Said on the reservation itself: it holds after a reload and on every device.
  if (r.left != null) return <Gone id={id} />;
  const row = statesNow().get(id);
  if (!row || row.state === 'none') return null;
  const late = row.state === 'late';
  return (
    <>
      {late && (
        <div class="notice-box" role="status">
          <span class="alert-mark" aria-hidden="true">
            !
          </span>
          <div>
            <b>Doveva liberare alle {hhmm(row.until)}</b>
            {row.next && (
              <p>
                Qui alle {hhmm(row.next.at)} arriva {groupName(row.next.name)}, in {row.next.people}.
              </p>
            )}
          </div>
        </div>
      )}
      {r.arr == null ? (
        <>
          <Button main icon="log-in" text="Arrivato" onClick={() => arrive(id)} />
          <Sent id={id} />
          {/* Seated by the clock alone, it may also have left. */}
          {row.state === 'seated' && <Button icon="log-out" text="Andato via" onClick={() => leave(id)} />}
        </>
      ) : (
        <Button main icon="log-out" text="Andato via" onClick={() => leave(id)} />
      )}
    </>
  );
}
