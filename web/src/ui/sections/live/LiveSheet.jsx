// The sheet of a table touched on the plan of Live: who is there, and the
// buttons to mark it. Nothing of the table itself.
import { useLayoutEffect } from 'preact/hooks';
import { hhmm } from '../../../core/format.js';
import { statesNow } from '../../actions/presence.js';
import { Panel } from '../../controls/Panel.jsx';
import { ctx, resById, rev } from '../../context.js';
import { presentMinute } from '../../moment.js';
import { groupName, peopleText, seatsText } from '../../plan/labels.js';
import { busy, panel } from '../../view.js';
import { hush, Presence } from '../bookings/Presence.jsx';

const ROOM_CLASSES = ['saletta', 'rettangolare', 'quadrata'];

export const closeSheet = () => (panel.value = null);

/**
 * Table i, drawn as g; state is its entry of tableStates, or null for an evening
 * that is not timed. open.res is the group it was touched for, which stays even
 * once it has left.
 */
export function LiveSheet({ open, i, g, state, onCover, fallback }) {
  void rev.value;
  const t = ctx.S.tables[i];
  const r = resById(open.res) ?? resById(state ? state.who?.id : t.p);
  // A sheet just up or changed takes no press for a moment.
  useLayoutEffect(() => {
    hush();
  }, [i, r?.id, r?.arr, r?.left]);
  const late = !!r && presentMinute() !== null && statesNow().get(r.id)?.state === 'late';
  const reset = state?.state === 'reset';
  let title = reset ? 'Riassetto' : 'Tavolo libero';
  let subtitle = seatsText(g.n);
  if (r) {
    title = groupName(r.n);
    subtitle = `${peopleText(r.p)} alle ${r.t}`;
  } else if (!reset && state?.next) subtitle += `, occupato dalle ${hhmm(state.next.at)}`;
  return (
    <Panel
      title={title}
      subtitle={subtitle}
      badge={<span class={'badge ' + (late ? 'late' : (ROOM_CLASSES[g.r] ?? 'outside'))}>{g.id}</span>}
      onClose={closeSheet}
      focus={open.focus}
      fallback={fallback}
      onCover={onCover}
      disabled={!!busy.value}
    >
      <div class="panel-content">{r && <Presence id={r.id} />}</div>
    </Panel>
  );
}
