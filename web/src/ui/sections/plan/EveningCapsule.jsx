// The name of the evening and the result of the checks, at the top of the plan.
import { useRef } from 'preact/hooks';
import { select } from '../../actions/tables.js';
import { useGlass } from '../../controls/glass.js';
import { Icon } from '../../controls/Icon.jsx';
import { ctx, rev } from '../../context.js';
import { press } from '../../plan/pointer.js';
import { page, panel, section } from '../../view.js';

/** What the second line says: the problem, or their number, or all is fine. */
function status(wrong, note) {
  if (wrong.length) return { kind: 'bad', text: wrong.length > 1 ? `${wrong.length} problemi` : wrong[0].short };
  if (note) return { kind: 'note', text: note };
  return { kind: 'ok', text: 'Passaggi rispettati' };
}

/**
 * wrong: the problems of the plan. note: a line about the connection, shown when
 * the plan has none. onShow(tables) moves the view to them. compact leaves the
 * second line to screen readers, but for the mark of a problem.
 */
export function EveningCapsule({ wrong, note, compact, onShow }) {
  const glass = useGlass();
  // Redraw when ctx changes.
  void rev.value;
  const { kind, text } = status(wrong, note);
  // Not announced at each step of a drag.
  const said = useRef(text);
  if (press.value !== 'drag') said.current = text;

  const open = (event) => {
    if (!wrong.length) {
      section.value = 'more';
      page.value = 'evenings';
      return;
    }
    // A touched table would keep its panel, and hide part of the plan.
    select(-1);
    if (wrong.length === 1 && wrong[0].tables.length) {
      panel.value = null;
      onShow(wrong[0].tables);
    } else panel.value = { kind: 'checks', focus: { opener: event.currentTarget } };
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
