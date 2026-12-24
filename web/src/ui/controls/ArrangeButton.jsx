// "Disponi i tavoli": arranges at once, or opens the options with its arrow.
import { select } from '../actions/tables.js';
import { autoArrange } from '../actions/layout.js';
import { busy, mode, panel } from '../view.js';
import { Icon } from './Icon.jsx';

/**
 * onArranged runs after the tables are placed. docked: the options are already
 * on screen, so there is no arrow to open them. disabled is for the main button
 * only; options is added to the panel value of the options it opens.
 */
export function ArrangeButton({ onArranged, docked, disabled, options }) {
  // What else the page waits for has its own words: here the button only waits.
  const waiting = !!busy.value?.text;
  const running = waiting ? null : busy.value;
  const p = running?.progress;
  const text = !running ? 'Disponi i tavoli' : p == null ? 'Calcolo…' : `Dispongo… ${Math.round(100 * p)}%`;
  // Announced in quarters, not at every percent.
  const said = !running ? '' : p == null ? 'Calcolo…' : `Dispongo… ${25 * Math.min(3, Math.floor(4 * p))}%`;
  const open = (event) => {
    // A touched table would take the panel back.
    select(-1);
    // A tap meant to close the options must not add a table or delete a zone.
    mode.value = null;
    panel.value = { ...options, kind: 'arrange', focus: { opener: event.currentTarget }, onArranged };
  };
  return (
    <>
      <div class="pri split">
        <button
          type="button"
          class="split-main"
          disabled={disabled || waiting}
          aria-disabled={running ? 'true' : undefined}
          onClick={async () => (await autoArrange()) && onArranged?.()}
        >
          {!running && <Icon name="layout-grid" />}
          {text}
        </button>
        {!docked && (
          <button
            type="button"
            class="split-arrow"
            aria-label="Opzioni per disporre"
            title="Opzioni per disporre"
            disabled={!!busy.value}
            onClick={open}
          >
            <Icon name="chevron-down" />
          </button>
        )}
      </div>
      <p class="sr-only" role="status">
        {said}
      </p>
    </>
  );
}
