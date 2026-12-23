// What an empty plan offers.
import { autoArrange } from '../../actions/layout.js';
import { Icon } from '../../controls/Icon.jsx';
import { busy, mode, sheet } from '../../view.js';

/** Pixels taken at the bottom left of a tablet by the legend and its margins. */
const LEGEND = 318;

export function NoTables({ area, tablet }) {
  const held = busy.value ? 'true' : undefined;
  return (
    <div
      class="no-tables"
      inert={sheet.value}
      style={{
        top: `${area.top}px`,
        bottom: `${area.bottom}px`,
        left: `${tablet ? LEGEND : 12}px`,
        right: `${tablet ? area.right : 12}px`,
      }}
    >
      <div>
        <p>Nessun tavolo</p>
        <button type="button" class="pri" aria-disabled={held} onClick={autoArrange}>
          <Icon name="layout-grid" />
          Disponi i tavoli
        </button>
        <button type="button" class="plain" aria-disabled={held} onClick={() => !busy.peek() && (mode.value = 'add')}>
          <Icon name="plus" />
          Aggiungi tavolo
        </button>
      </div>
    </div>
  );
}
