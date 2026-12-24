// Who changes table, to be confirmed before anything moves. Minimal version:
// the one of the arrangement takes its place, with the same props.
import { tableNames } from '../../../evening/names.js';
import { Icon } from '../../controls/Icon.jsx';
import { Panel } from '../../controls/Panel.jsx';
import { ctx, env, resById, rev, roomOf } from '../../context.js';
import { groupName } from '../../plan/labels.js';
import { placeKey } from '../../../tables/shape.js';

const ROOM_CLASSES = ['saletta', 'rettangolare', 'quadrata'];

export function WhoMoves({ proposal, onConfirm, onCancel }) {
  // The evening may change while the props stay the same.
  void rev.value;
  const marks = (records, tables) => {
    const names = tableNames(tables, env());
    const at = new Map(tables.map((t, i) => [placeKey(t), names[i]]));
    return records.map((t) => (
      <span key={placeKey(t)} class={'booking-mark ' + (ROOM_CLASSES[roomOf(t)] ?? 'outside')}>
        {at.get(placeKey(t))}
      </span>
    ));
  };
  const n = proposal.changes.length;
  return (
    <Panel title={n === 1 ? 'Cambia tavolo 1 gruppo' : `Cambiano tavolo ${n} gruppi`} focus={{}} onClose={onCancel}>
      <div class="panel-content who-moves">
        <ul class="card">
          {proposal.changes.map(({ id, from, to }) => {
            const r = resById(id);
            return (
              <li key={id} class="row">
                <span class="row-text">
                  {groupName(r?.n)}
                  <small>
                    {r?.p} persone alle {r?.t}
                  </small>
                </span>
                {marks(from, ctx.S.tables)}
                <Icon name="chevron-right" />
                {marks(to, proposal.tables)}
              </li>
            );
          })}
        </ul>
        <button type="button" class="pri" onClick={onConfirm}>
          Cambia i tavoli
        </button>
        <button type="button" class="presence-other" onClick={onCancel}>
          Annulla, lascia tutto com'è
        </button>
      </div>
    </Panel>
  );
}
