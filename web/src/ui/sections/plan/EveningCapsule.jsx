// The name of the evening and the result of the checks, at the top of the plan.
import { useRef } from 'preact/hooks';
import { select } from '../../actions/tables.js';
import { useGlass } from '../../controls/glass.js';
import { Icon } from '../../controls/Icon.jsx';
import { ctx, rev } from '../../context.js';
import { press } from '../../plan/pointer.js';
import { mode, page, panel, section } from '../../view.js';

/** What the second line says: the problem, or their number, or all is fine. */
function status(wrong, notes, note) {
  if (wrong.length) return { kind: 'bad', text: wrong.length > 1 ? `${wrong.length} problemi` : wrong[0].short };
  if (note) return { kind: 'note', text: note };
  const counted = notes ? `, ${notes} ${notes === 1 ? 'nota' : 'note'}` : '';
  return { kind: 'ok', text: 'Passaggi rispettati' + counted };
}

/**
 * wrong: the problems of the plan. notes: how many things are only good to know.
 * note: a line about the connection, shown when the plan has no problem.
 * onShow(tables) moves the view to them. compact leaves the second line to
 * screen readers, but for the mark of a problem.
 */
export function EveningCapsule({ wrong, notes, note, compact, onShow }) {
  const glass = useGlass();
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

  return (
    <>
      <button
        type="button"
        class={compact ? 'glass capsule evening-name compact' : 'glass capsule evening-name'}
        ref={glass}
        onClick={open}
      >
        <span class="evening-title">
          <b>{ctx.S.name}</b>
          <Icon name="chevron-down" />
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
      </button>
      <p class="sr-only" role="status">
        {said.current}
      </p>
    </>
  );
}
