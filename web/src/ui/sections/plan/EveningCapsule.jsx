// The name of the evening, its time and the dot of the problems, at the top of the plan.
import { useRef } from 'preact/hooks';
import { select } from '../../actions/tables.js';
import { useGlass } from '../../controls/glass.js';
import { Icon } from '../../controls/Icon.jsx';
import { ctx, rev } from '../../context.js';
import { press } from '../../plan/pointer.js';
import { isTimed } from '../../moment.js';
import { mode, page, panel, section, timeOpen, wide } from '../../view.js';
import { TimePill } from './TimePill.jsx';

/** What screen readers hear of the dot: the problem, or their number, or all is fine. */
function status(wrong, notes) {
  if (wrong.length) return wrong.length > 1 ? `${wrong.length} problemi` : wrong[0].short;
  return 'Passaggi rispettati' + (notes ? `, ${notes} ${notes === 1 ? 'nota' : 'note'}` : '');
}

/** Green and empty, or red with their number. Without onClick it is only a sign. */
export function ProblemDot({ count, label, onClick }) {
  const Tag = onClick ? 'button' : 'span';
  return (
    <Tag
      {...(onClick ? { type: 'button', 'aria-label': label, onClick } : { 'aria-hidden': 'true' })}
      class={count ? 'problem-dot bad' : 'problem-dot'}
    >
      <i>{count || ''}</i>
    </Tag>
  );
}

export function Glass({ as: Tag = 'div', children, ...props }) {
  const ref = useGlass();
  return (
    <Tag {...props} ref={ref}>
      {children}
    </Tag>
  );
}

/** wrong: the problems of the plan. notes: how many things are only good to know. */
export function EveningCapsule({ wrong, notes }) {
  // Redraw when ctx changes.
  void rev.value;
  const text = status(wrong, notes);
  // Not announced at each step of a drag.
  const said = useRef(text);
  if (press.value !== 'drag') said.current = text;

  /** Leaves the table and the chart for what the touch opens; false under a finger. */
  const leave = () => {
    // Not under a table held or dragged, which would jump with the view.
    if (press.value) return false;
    // A touched table would keep its panel, which hides part of the plan and
    // leaves the bar of another section inert.
    select(-1);
    // The chart does not stay under the list.
    if (!wide.peek()) timeOpen.value = false;
    return true;
  };
  const openEvenings = () => {
    if (!leave()) return;
    panel.value = null;
    section.value = 'more';
    page.value = 'evenings';
  };
  const openChecks = (event) => {
    if (!leave()) return;
    // A tap meant to close the list must not add a table or delete a zone.
    mode.value = null;
    panel.value = { kind: 'checks', focus: { opener: event.currentTarget } };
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
  // The capsule is the button, unless the time stands in it too.
  const name = (Button, props) => (
    <Button type="button" onClick={openEvenings} {...props}>
      <span class="evening-title">
        <b>{ctx.S.name}</b>
        <Icon name="chevron-down" />
      </span>
    </Button>
  );
  return (
    <>
      {timed ? (
        <Glass key="timed" class="glass capsule name-capsule">
          {name('button', { class: 'evening-name' })}
          <TimePill onToggle={toggleTime} />
        </Glass>
      ) : (
        name(Glass, { key: 'name', as: 'button', class: 'glass capsule evening-name' })
      )}
      <ProblemDot key="dot" count={wrong.length} label={text} onClick={openChecks} />
      <p class="sr-only" role="status">
        {said.current}
      </p>
    </>
  );
}
