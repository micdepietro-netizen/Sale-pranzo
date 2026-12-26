// Short messages above the tools. One goes by itself; what must not be missed
// stays until it is closed.
import { useEffect } from 'preact/hooks';
import { rev } from '../context.js';
import { connectionNote } from '../live/state.js';
import { dismiss, lastingText } from '../live/words.js';
import { busy, lasting, notice, panel, progress, section, sending, sheet } from '../view.js';
import { Icon } from './Icon.jsx';

/** Long sentences take longer to read. */
const shownFor = (text) => (text.length > 40 ? 8000 : 4000);

/**
 * The line of a lost or old connection, where the plan is looked at. It stays as
 * long as what it says, under any other notice.
 */
function linkNote() {
  // Redraw when the connection changes.
  void rev.value;
  return section.value === 'plan' || section.value === 'live' ? connectionNote() : '';
}

export function Notice() {
  const text = notice.value;
  const stays = lastingText(lasting.value);
  const link = linkNote();
  const said = text || progress.value || (sending.value ? 'Invio le modifiche rimaste…' : '');
  const shown = said || link;
  useEffect(() => {
    if (!text) return undefined;
    const timer = setTimeout(() => (notice.value = ''), shownFor(text));
    return () => clearTimeout(timer);
  }, [text]);
  // The regions are always there, so that screen readers hear the change.
  return (
    // A menu opens on top, where the notice would cover it.
    <div class={sheet.value && !panel.value.menu ? 'notice over-sheet' : 'notice'}>
      {busy.value?.giveUp && (
        <div class="notice-wait">
          <p role="status">
            <span>{busy.value.text}</span>
          </p>
          <button type="button" class="stop" onClick={busy.value.giveUp}>
            {busy.value.action ?? 'Annulla'}
          </button>
        </div>
      )}
      <div class="notice-stays" hidden={!stays}>
        <p role="status">{stays && <span>{stays}</span>}</p>
        <button type="button" aria-label="Chiudi l’avviso" onClick={dismiss}>
          <Icon name="x" />
        </button>
      </div>
      <p role="status">{shown && <span class={said ? undefined : 'link'}>{shown}</span>}</p>
    </div>
  );
}
