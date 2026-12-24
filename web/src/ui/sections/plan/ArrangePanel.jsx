// How to arrange the tables, and the other ways to fill or empty the plan.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { ROOMS } from '../../../plan/rooms.js';
import { shape } from '../../../tables/shape.js';
import {
  autoArrange,
  clearPlan,
  fillCapacity,
  mayFill,
  mayParty,
  partyInQuadrata,
  redoFromZero,
} from '../../actions/layout.js';
import { needed, underWay } from '../../actions/proposals.js';
import { Icon } from '../../controls/Icon.jsx';
import { Panel } from '../../controls/Panel.jsx';
import { Row } from '../../controls/Rows.jsx';
import { Segmented } from '../../controls/Segmented.jsx';
import { Stepper } from '../../controls/Stepper.jsx';
import { Switch } from '../../controls/Switch.jsx';
import { ctx, rebuildFloor, rev } from '../../context.js';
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

/** Saves a setting that changes nothing on the plan; it is shared with the evening. */
function keep(write) {
  if (busy.peek()) return;
  write(ctx.S);
  ctx.refresh();
}

/** No limit of moves is kept as the highest number: no group has as many tables. */
const NO_LIMIT = 99;
/** Where a limit starts from. */
const MOVES = 4;

/** A number of the evening: typed, or a step at a time. missing: its box asks for it. */
function Limit({ name, value, placeholder, none, less, more, onLess, onMore, onType, onEnter, input, missing }) {
  return (
    <div class="row limit">
      <span>{name}</span>
      <Stepper
        label={name}
        text={value === '' ? (none ?? placeholder) : value}
        {...{ less, more, onLess, onMore }}
        repeat
      >
        {/* One width in every row, so that the buttons of the rows stay aligned. */}
        <span class="limit-field">
          <input
            ref={input}
            aria-label={name}
            aria-invalid={missing || undefined}
            inputMode="numeric"
            maxLength={3}
            placeholder={placeholder}
            value={value}
            onInput={(e) => onType(e.currentTarget.value.trim())}
            onBlur={(e) => (e.currentTarget.value = value)}
            onKeyDown={(e) => e.key === 'Enter' && (onEnter ? onEnter() : e.currentTarget.blur())}
          />
          {value === '' && none && <small aria-hidden="true">{none}</small>}
        </span>
      </Stepper>
    </div>
  );
}

function Limits({ input, asking, onEnter }) {
  // Redraw when ctx changes.
  void rev.value;
  const { sim, res, tables } = ctx.S;
  const { stock } = sim;
  const moves = sim.maxMoves ?? NO_LIMIT;
  const setStock = (n) => keep((S) => (S.sim.stock = Math.min(999, Math.max(1, n))));
  const setMoves = (n) => keep((S) => (S.sim.maxMoves = Math.min(NO_LIMIT, Math.max(0, n))));
  // Without a number, the first step gives the tables now on the plan.
  const start = () => Math.max(1, tables.reduce((n, t) => n + shape(t).n, 0) || res.length);
  return (
    <div class="card">
      <Limit
        name="Tavoli disponibili"
        input={input}
        missing={asking && stock == null}
        onEnter={onEnter}
        value={stock ?? ''}
        placeholder="?"
        less="Un tavolo in meno"
        more="Un tavolo in più"
        onLess={stock > 1 ? () => setStock(ctx.S.sim.stock - 1) : undefined}
        onMore={() => setStock(ctx.S.sim.stock == null ? start() : ctx.S.sim.stock + 1)}
        onType={(text) => /^\d+$/.test(text) && +text > 0 && setStock(+text)}
      />
      <Limit
        name="Spostamenti per gruppo"
        value={moves >= NO_LIMIT ? '' : moves}
        none="senza limite"
        less="Uno spostamento in meno"
        more="Uno spostamento in più"
        onLess={moves > 0 ? () => setMoves(moves >= NO_LIMIT ? MOVES : moves - 1) : undefined}
        onMore={moves < NO_LIMIT ? () => setMoves(moves + 1) : undefined}
        onType={(text) => /^\d*$/.test(text) && setMoves(text === '' ? NO_LIMIT : +text)}
      />
    </div>
  );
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
  // "Tavoli disponibili" is asked before anything is arranged.
  const asking = needed.value;
  const stockInput = useRef(null);
  useEffect(() => {
    if (asking) stockInput.current?.focus();
  }, [asking]);
  const confirm = () => {
    const { answer } = asking;
    answer(true);
    if (!docked) panel.value = null;
  };
  const show = (on) => {
    refocus.current = body.current.contains(document.activeElement);
    setChoosing(on);
  };
  // A sheet closes to show the plan; the options of a tablet stay.
  function close() {
    if (!docked) panel.value = null;
  }
  // Closed by hand, what was under the options may come back.
  const dismiss = () => (panel.value?.close ? panel.value.close() : close());
  const onArranged = panel.value?.onArranged;
  const run = async (action) => {
    close();
    if (await action()) onArranged?.();
  };

  // The options stay open under the question, and after a no.
  const replace = async (may, action) => {
    if (await may()) run(action);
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
            <Limits
              input={stockInput}
              asking={!!asking}
              onEnter={asking && ctx.S.sim.stock != null ? confirm : undefined}
            />
            <div class="card">
              <button type="button" class="row order" onClick={() => show(true)}>
                <span class="row-text">Riempi in ordine</span>
                <span class="sr-only">: {names(sim.order)}</span>
                <span class="row-value">
                  {marks(sim.order)}
                  <Icon name="chevron-right" />
                </span>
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
            {asking ? (
              <button type="button" class="pri" disabled={ctx.S.sim.stock == null} onClick={confirm}>
                Conferma
              </button>
            ) : (
              !wide.value && (
                <button type="button" class="pri" onClick={() => run(autoArrange)}>
                  <Icon name="layout-grid" />
                  Disponi i tavoli
                </button>
              )
            )}
            {!asking && !underWay() && (
              <button type="button" class="second" onClick={() => run(redoFromZero)}>
                <Icon name="rotate-ccw" />
                Rifai da zero
              </button>
            )}
            <div class="others">
              <button type="button" onClick={() => replace(mayFill, fillCapacity)}>
                <span>Capienza </span>
                <span>massima</span>
              </button>
              <button type="button" onClick={() => replace(mayParty, partyInQuadrata)}>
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
