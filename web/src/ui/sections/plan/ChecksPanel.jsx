// The list of the problems of the plan, and what is only good to know.
import { Glued } from '../../controls/Glued.jsx';
import { ROOMS } from '../../../plan/rooms.js';
import { shape } from '../../../tables/shape.js';
import { Panel } from '../../controls/Panel.jsx';
import { Row } from '../../controls/Rows.jsx';
import { ctx, rev } from '../../context.js';
import { panel, wide } from '../../view.js';

/** What the legend of a tablet says, for a phone. */
function Totals({ floor }) {
  const tables = floor.indexes.map((i) => ctx.S.tables[i]);
  const sum = (list, of) => list.reduce((total, x) => total + of(x), 0);
  return (
    <div class="card">
      <Row text="Coperti" value={String(sum(floor.geometry, (g) => g.n))} />
      <Row text="Tavoli" value={String(tables.length)} />
      <Row text="Moduli" value={String(sum(tables, (t) => shape(t).n))} />
      {ROOMS.map((room, i) => {
        const n = floor.geometry.filter((g) => g.r === i).length;
        return <Row key={room.k} text={room.name} value={`${n} ${n === 1 ? 'tavolo' : 'tavoli'}`} />;
      })}
    </div>
  );
}

const ALERT = (
  <span class="alert-mark" aria-hidden="true">
    !
  </span>
);

/** onShow(tables) moves the view to them. */
export function ChecksPanel({ list, floor, onShow }) {
  // Redraw when ctx changes.
  void rev.value;
  const tablet = wide.value;
  const close = () => (panel.value = null);
  const show = (tables) => () => {
    // A sheet closes to show the plan.
    if (!tablet) close();
    onShow(tables);
  };
  const group = (title, icon, items) =>
    items.length > 0 && (
      <>
        <h3>{title}</h3>
        <div class="card">
          {items.map((p, i) => (
            <Row
              key={i}
              icon={icon}
              text={<Glued text={p.text} />}
              onClick={p.tables.length ? show(p.tables) : undefined}
            />
          ))}
        </div>
      </>
    );
  const wrong = list.filter((p) => !p.ok);
  return (
    <Panel title="Controlli" onClose={close} focus={panel.value?.focus}>
      <div class="panel-content checks">
        {group('Problemi', ALERT, wrong)}
        {!wrong.length && <p>Passaggi rispettati</p>}
        {group(
          'Da sapere',
          'info',
          list.filter((p) => p.ok),
        )}
        {!tablet && <Totals floor={floor} />}
      </div>
    </Panel>
  );
}
