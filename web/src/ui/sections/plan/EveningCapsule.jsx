// The name of the evening and the result of the checks, at the top of the plan.
import { useRef } from 'preact/hooks';
import { select } from '../../actions/tables.js';
import { useGlass } from '../../controls/glass.js';
import { hhmm } from '../../../core/format.js';
import { Icon } from '../../controls/Icon.jsx';
import { ctx, rev } from '../../context.js';
import { press } from '../../plan/pointer.js';
import { isTimed, presentMinute } from '../../moment.js';
import { mode, page, panel, section, timeOpen, wide } from '../../view.js';
import { TimePill } from './TimePill.jsx';

/** "gio 31/12" for an evening of another day, or else nothing. */
function otherDay(date) {
  if (!date || presentMinute() !== null) return '';
  const [y, m, d] = date.split('-').map(Number);
  const weekday = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'][new Date(y, m - 1, d).getDay()];
  return `${weekday} ${d}/${m}`;
}

/** What the second line says: the problem, or their number, the day, or all is fine. */
function status(wrong, notes, note) {
  if (wrong.length) return { kind: 'bad', text: wrong.length > 1 ? `${wrong.length} problemi` : wrong[0].short };
  if (note) return { kind: 'note', text: note };
  const day = otherDay(ctx.S.sim.date);
  if (day) return { kind: 'note', text: day };
  const counted = notes ? `, ${notes} ${notes === 1 ? 'nota' : 'note'}` : '';
  return { kind: 'ok', text: 'Passaggi rispettati' + counted };
}

function Glass({ as: Tag = 'div', children, ...props }) {
  const ref = useGlass();
  return (
    <Tag {...props} ref={ref}>
      {children}
    </Tag>
  );
}

/**
 * wrong: the problems of the plan. notes: how many things are only good to know.
 * note: a line about the connection, shown when the plan has no problem.
 * onShow(tables) moves the view to them. compact leaves the second line to
 * screen readers, but for the mark of a problem. look: of Live, where nothing
 * opens from it and the time is the present one, or none.
 */
export function EveningCapsule({ wrong, notes, note, compact, onShow, look }) {
  // Redraw when ctx changes.
  void rev.value;
  const { kind, text } = status(wrong, notes, note);
  // Not announced at each step of a drag.
  const said = useRef(text);
  if (press.value !== 'drag') said.current = text;

  const open = (event) => {
    // Not under a table held or dragged, which would jump with the view.
    if (press.value) return;
    // A touched table would keep its panel, which hides part of the plan and
    // leaves the bar of another section inert.
    select(-1);
    // The chart does not stay under the list.
    if (!wide.peek()) timeOpen.value = false;
    if (!wrong.length && !notes) {
      panel.value = null;
      section.value = 'more';
      page.value = 'evenings';
    } else if (wrong.length === 1 && !notes && wrong[0].tables.length) {
      panel.value = null;
      onShow(wrong[0].tables);
    } else {
      // A tap meant to close the list must not add a table or delete a zone.
      mode.value = null;
      panel.value = { kind: 'checks', focus: { opener: event.currentTarget } };
    }
  };

  const timed = isTimed(ctx.S);
  const toggleTime = () => {
    const show = !timeOpen.peek();
    if (show) {
      // The chart takes the place of the tools and of what is under them.
      mode.value = null;
      if (!wide.peek()) {
        select(-1);
        panel.value = null;
      }
    }
    timeOpen.value = show;
  };
  const small = compact ? ' compact' : '';
  // The capsule is the button, unless the time stands in it too.
  const lines = (
    <>
      <span class="evening-title">
        <b>{ctx.S.name}</b>
        {!look && <Icon name="chevron-down" />}
      </span>
      <span class={'evening-state ' + kind}>
        {kind === 'ok' && <Icon name="check" />}
        {kind === 'bad' && (
          <i class="mark" aria-hidden="true">
            !
          </i>
        )}
        <span>{text}</span>
      </span>
    </>
  );
  const name = (Button, props) => (
    <Button type="button" onClick={open} {...props}>
      {lines}
    </Button>
  );
  const spoken = (
    <p class="sr-only" role="status">
      {said.current}
    </p>
  );
  if (look) {
    const now = presentMinute();
    return (
      <>
        {now === null ? (
          <Glass key="name" class="glass capsule evening-name look">
            {lines}
          </Glass>
        ) : (
          <Glass key="timed" class="glass capsule name-capsule">
            <div class="evening-name look">{lines}</div>
            <div class="time-pill">
              <b>{hhmm(now)}</b>
              <small>adesso</small>
            </div>
          </Glass>
        )}
        {spoken}
      </>
    );
  }
  return (
    <>
      {timed ? (
        <Glass key="timed" class={'glass capsule name-capsule' + small}>
          {name('button', { class: 'evening-name' })}
          <TimePill onToggle={toggleTime} />
        </Glass>
      ) : (
        name(Glass, { key: 'name', as: 'button', class: 'glass capsule evening-name' + small })
      )}
      {spoken}
    </>
  );
}
