// "Arrivato" and "Andato via", and the warning on a group past its time.
import { hhmm } from '../../../core/format.js';
import { arrive, leave, statesNow } from '../../actions/presence.js';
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

export function Presence({ id }) {
  // Its only prop stays the same while the evening changes.
  void rev.value;
  const r = resById(id);
  if (!r || presentMinute() === null) return null;
  const row = statesNow().get(id);
  if (!row || row.state === 'none' || r.left != null) return null;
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
          {/* Seated by the clock alone, it may also have left. */}
          {row.state === 'seated' && <Button icon="log-out" text="Andato via" onClick={() => leave(id)} />}
        </>
      ) : (
        <Button main icon="log-out" text="Andato via" onClick={() => leave(id)} />
      )}
    </>
  );
}
