// The sheet of a table touched on the plan of Live: who is there, and the
// buttons to mark it. Nothing of the table itself.
import { useLayoutEffect } from 'preact/hooks';
import { hhmm } from '../../../core/format.js';
import { mayArrive } from '../../../evening/livelist.js';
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
 * The group the sheet of table t is about: who is there, or who is due at a free
 * one soon enough to be marked. state is as for LiveSheet.
 */
export function holderOf(t, state) {
  if (!state) return t.p;
  if (state.who) return state.who.id;
  const now = presentMinute();
  const next = resById(state.next?.id);
  return state.state === 'free' && now !== null && next && mayArrive(next, now, ctx.S.sim) ? next.id : undefined;
}

/**
 * Table i, drawn as g; state is its entry of tableStates, or null for an evening
 * that is not timed. open.res is the group it was touched for, which stays even
 * once it has left.
 */
export function LiveSheet({ open, i, g, state, onCover, fallback }) {
  void rev.value;
  const t = ctx.S.tables[i];
  const r = resById(open.res) ?? resById(holderOf(t, state));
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
  } else if (!reset && state?.next) {
    const { name, people, at } = state.next;
    // Who comes later; on another day, only from when.
    if (presentMinute() === null) subtitle += `, occupato dalle ${hhmm(at)}`;
    else subtitle = `${groupName(name)}, ${peopleText(people)} alle ${hhmm(at)}`;
  }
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
