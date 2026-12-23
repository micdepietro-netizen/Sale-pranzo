// How to arrange the tables, and the other ways to fill or empty the plan.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { ROOMS } from '../../../plan/rooms.js';
import { autoArrange, clearPlan, fillCapacity, partyInQuadrata } from '../../actions/layout.js';
import { Icon } from '../../controls/Icon.jsx';
import { Panel } from '../../controls/Panel.jsx';
import { Row } from '../../controls/Rows.jsx';
import { Segmented } from '../../controls/Segmented.jsx';
import { Switch } from '../../controls/Switch.jsx';
import { ctx, rebuildFloor, rev } from '../../context.js';
import { save } from '../../storage.js';
import { busy, panel, wide } from '../../view.js';

/** The orders in which the rooms can be filled, by their letters. */
const FILL_ORDERS = ['QRS', 'QSR', 'RQS', 'RSQ', 'SRQ', 'SQR'];
const CLASSES = { S: 'saletta', R: 'rettangolare', Q: 'quadrata' };

const names = (order) => [...order].map((k) => ROOMS.find((r) => r.k === k).name).join(', ');

const marks = (order) => (
  <span class="marks" aria-hidden="true">
    {[...order].map((k, i) => (
      <i key={k} class={CLASSES[k]}>
        {i + 1}
      </i>
    ))}
  </span>
);

/** Saves a setting that changes nothing on the plan. */
function keep(write) {
  if (busy.peek()) return;
  write(ctx.S);
  save();
  rev.value = rev.peek() + 1;
}

/** The order is the one of the evening too, which is simulated again. */
function reorder(order) {
  if (busy.peek()) return;
  ctx.S.sim.order = order;
  ctx.refresh();
}

/** Changes a setting of the rooms themselves. */
function rebuild(key, on) {
  if (busy.peek()) return;
  ctx.S.p[key] = on;
  rebuildFloor();
  ctx.refresh();
}

const HEADS = [
  ['compatto', 'Con capotavola', 'meno moduli'],
  ['comodo', 'Senza', 'più spazio'],
].map(([value, text, note]) => [
  value,
  <>
    {text}
    <small>{note}</small>
  </>,
]);

export function ArrangePanel({ docked }) {
  // Redraw when ctx changes.
  void rev.value;
  const { p, sim } = ctx.S;
  const [choosing, setChoosing] = useState(false);
  const body = useRef(null);
  // Where the focus goes when the keys open or leave the list.
  const refocus = useRef(false);
  useLayoutEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    body.current.querySelector(choosing ? 'button' : '.order').focus();
  }, [choosing]);
  const show = (on) => {
    refocus.current = body.current.contains(document.activeElement);
    setChoosing(on);
  };
  // A sheet closes to show the plan; the options of a tablet stay.
  const close = () => {
    if (!docked) panel.value = null;
  };
  // Closed by hand, what was under the options may come back.
  const dismiss = () => (panel.value?.close ? panel.value.close() : close());
  const onArranged = panel.value?.onArranged;
  const run = async (action) => {
    close();
    if (await action()) onArranged?.();
  };

  // The empty plan is shown, unless the question was answered with no.
  const clear = async () => {
    if (!(await clearPlan())) return;
    close();
    onArranged?.();
  };

  return (
    <Panel title="Come disporli" docked={docked} onClose={dismiss} focus={panel.value?.focus} disabled={!!busy.value}>
      <div class="panel-content arrange" ref={body}>
        {choosing ? (
          <div class="card">
            <Row icon="chevron-left" text="Indietro" onClick={() => show(false)} />
            {FILL_ORDERS.map((order) => (
              <Row
                key={order}
                icon={sim.order === order ? 'check' : null}
                text={names(order)}
                note={marks(order)}
                pressed={sim.order === order}
                onClick={() => {
                  reorder(order);
                  show(false);
                }}
              />
            ))}
          </div>
        ) : (
          <>
            <div class="heads">
              <Segmented
                label="Capotavola"
                options={HEADS}
                value={p.comfort}
                onChange={(v) => keep((S) => (S.p.comfort = v))}
              />
            </div>
            <div class="card">
              <button type="button" class="row order" onClick={() => show(true)}>
                <span class="row-text">Riempi in ordine</span>
                <span class="sr-only">: {names(sim.order)}</span>
                {marks(sim.order)}
                <Icon name="chevron-down" />
              </button>
              <Switch
                label="Quadrata a file orizzontali"
                checked={p.rows !== false}
                onChange={(on) => keep((S) => (S.p.rows = on))}
              />
              <Switch
                label="Saletta e Rettangolare unite"
                checked={!!p.merge}
                onChange={(on) => rebuild('merge', on)}
              />
              <Switch label="Porte della Quadrata aperte" checked={!!p.doors} onChange={(on) => rebuild('doors', on)} />
            </div>
            {/* A tablet has the button on screen beside its options. */}
            {!wide.value && (
              <button type="button" class="pri" onClick={() => run(autoArrange)}>
                <Icon name="layout-grid" />
                Disponi i tavoli
              </button>
            )}
            <div class="others">
              <button type="button" onClick={() => run(fillCapacity)}>
                <span>Capienza </span>
                <span>massima</span>
              </button>
              <button type="button" onClick={() => run(partyInQuadrata)}>
                <span>Festa </span>
                <span>4 file da 20</span>
              </button>
              <button type="button" class="delete" onClick={clear}>
                <span>Svuota </span>
                <span>la pianta</span>
              </button>
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}
