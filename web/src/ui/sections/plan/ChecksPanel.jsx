// The list of the problems of the plan, and what is only good to know.
import { ROOMS } from '../../../plan/rooms.js';
import { shape } from '../../../tables/shape.js';
import { Panel } from '../../controls/Panel.jsx';
import { Row } from '../../controls/Rows.jsx';
import { ctx, rev } from '../../context.js';
import { panel, wide } from '../../view.js';

/** What the legend of a tablet says, for a phone. */
function Totals() {
  const { S, A } = ctx;
  const sum = (list, of) => list.reduce((total, x) => total + of(x), 0);
  return (
    <div class="card">
      <Row text="Coperti" value={String(sum(A.g, (g) => g.n))} />
      <Row text="Tavoli" value={String(S.tables.length)} />
      <Row text="Moduli" value={String(sum(S.tables, (t) => shape(t).n))} />
      {ROOMS.map((room, i) => {
        const n = A.g.filter((g) => g.r === i).length;
        return <Row key={room.k} text={room.name} value={`${n} ${n === 1 ? 'tavolo' : 'tavoli'}`} />;
      })}
    </div>
  );
}

/** onShow(tables) moves the view to them. */
export function ChecksPanel({ list, onShow }) {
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
        <div class={`card ${icon}`}>
          {items.map((p, i) => (
            <Row key={i} icon={icon} text={p.text} onClick={p.tables.length ? show(p.tables) : undefined} />
          ))}
        </div>
      </>
    );
  const wrong = list.filter((p) => !p.ok);
  return (
    <Panel title="Controlli" onClose={close} focus={panel.value?.focus}>
      <div class="panel-content checks">
        {!tablet && <Totals />}
        {group('Problemi', 'circle-alert', wrong)}
        {!wrong.length && <p>Passaggi rispettati</p>}
        {group(
          'Da sapere',
          'info',
          list.filter((p) => p.ok),
        )}
      </div>
    </Panel>
  );
}
