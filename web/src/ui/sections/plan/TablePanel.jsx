// What can be seen and changed of the touched table.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { MODULE, shape } from '../../../tables/shape.js';
import { mirror, mirrorsOf, setGroup, sideCount } from '../../../tables/sides.js';
import { change, chooseSeats, deleteSelected, modify, rotate, select } from '../../actions/tables.js';
import { Icon } from '../../controls/Icon.jsx';
import { Panel } from '../../controls/Panel.jsx';
import { Row } from '../../controls/Rows.jsx';
import { Segmented } from '../../controls/Segmented.jsx';
import { Stepper } from '../../controls/Stepper.jsx';
import { Switch } from '../../controls/Switch.jsx';
import { ctx, resById, rev } from '../../context.js';
import { floorGeometry, floorTables, lateTables, standing } from '../../plan/atMinute.js';
import { tableText, groupName } from '../../plan/labels.js';
import { busy, panel, wide } from '../../view.js';
import { SeatsDialog } from './SeatsDialog.jsx';
import { headsOf, TableDrawing } from './TableDrawing.jsx';
import { LateNotice } from '../bookings/Presence.jsx';

const ROOM_CLASSES = ['saletta', 'rettangolare', 'quadrata'];
const LONGEST = 14;
const LONGEST_ARM = 10;
/** The tallest table drawn in the card of a phone, in pixels, so that the whole card fits. */
const DRAWN = 78;

const count = (n, one, many) => `${n} ${+n === 1 ? one : many}`;

/** The names of the two buttons of a stepper that counts modules. */
const MODULES = { less: 'Togli un modulo', more: 'Aggiungi un modulo' };

/** The three shapes as little modules, on a 12 cm grid. */
const PICTURES = {
  I: [
    [0, 0.5],
    [1, 0.5],
    [2, 0.5],
  ],
  L: [
    [0, 0],
    [1, 0],
    [2, 0],
    [2, 1],
  ],
  U: [
    [0, 0],
    [1, 0],
    [2, 0],
    [0, 1],
    [2, 1],
  ],
};
export const picture = (sh) => (
  <svg viewBox="-1 -1 38 26" width="38" height="26" aria-hidden="true">
    {PICTURES[sh].map(([x, y]) => (
      <rect key={`${x} ${y}`} x={x * 12} y={y * 12} width="11" height="11" rx="2.5" fill="currentColor" />
    ))}
  </svg>
);
const SHAPES = [
  ['I', 'In linea', picture('I')],
  ['L', 'A L', picture('L')],
  ['U', 'A U', picture('U')],
];

const reshape = (sh) =>
  modify((t) => {
    t.sh = sh;
    if (sh === 'I') t.a = 0;
    else {
      t.a = t.a || 2;
      if (sh === 'U') t.k = Math.max(3, t.k);
    }
  });

const toggleHead = (head) => change((t) => (t.h[head] = t.h[head] ? 0 : 1));

/** "Manuale": numbers chosen before come back, and then the table is fixed. */
const toggleManual = (on) =>
  change((t) => {
    const sides = on ? (t.sides ?? Array(sideCount(t)).fill(null)) : t.sides;
    chooseSeats(t, sides, on, on && sides.some((n) => n !== null));
  });

/** The two mirrors, with the icon that shows each. */
const MIRRORS = [
  ['vertical', 'Verticale', 'flip-horizontal-2'],
  ['horizontal', 'Orizzontale', 'flip-vertical-2'],
];

/** Less and more around a number of modules, its name under it. */
function Modules({ name, value, hidden, min, max, set }) {
  return (
    <Stepper
      label={name}
      text={
        <>
          {value} <small>{name}</small>
          {hidden && <span class="sr-only">, {hidden}</span>}
        </>
      }
      {...MODULES}
      onLess={value > min ? () => set(value - 1) : undefined}
      onMore={value < max ? () => set(value + 1) : undefined}
    />
  );
}

const assign = (id) =>
  change((t) => {
    setGroup(t, id);
    ctx.unplaced = ctx.unplaced.filter((other) => other !== id);
  });

/** "Nessuna" and every group, with the tables of those already placed. */
function Groups({ table, onDone }) {
  const choose = (id) => {
    if (table.p !== id) assign(id);
    onDone();
  };
  // A table used twice by a group is named once.
  const at = (id) => [...new Set(ctx.S.tables.flatMap((t, i) => (t.p === id ? [ctx.A.g[i].id] : [])))].join(', ');
  const chosen = resById(table.p)?.id ?? null;
  return (
    <div class="card groups">
      <Row icon="chevron-left" text="Indietro" onClick={onDone} />
      <Row text="Nessuna" pressed={chosen === null} onClick={() => choose(null)} />
      {ctx.S.res.map((r) => (
        <Row
          key={r.id}
          text={groupName(r.n)}
          note={count(r.p, 'persona', 'persone')}
          value={at(r.id)}
          pressed={chosen === r.id}
          onClick={() => choose(r.id)}
        />
      ))}
    </div>
  );
}

/** What is done with the whole table: at the bottom of the card. */
function Actions({ table: t, onGroup, groupButton, onDelete }) {
  return (
    <div class="actions">
      <button type="button" onClick={rotate}>
        <Icon name="rotate-cw" />
        Ruota
      </button>
      <button
        type="button"
        aria-pressed={t.lock ? 'true' : 'false'}
        onClick={() => change((u) => (u.lock = u.lock ? 0 : 1), false)}
      >
        <Icon name="lock" />
        {t.lock ? 'Fissato' : 'Fissa'}
      </button>
      <button type="button" onClick={onGroup} ref={groupButton}>
        <Icon name="users" />
        Gruppo
      </button>
      <button type="button" class="delete" onClick={onDelete}>
        <Icon name="trash-2" />
        Elimina
      </button>
    </div>
  );
}

function Controls({ table: t, drawing, onSeats, actions }) {
  const s = shape(t);
  const sh = t.sh || 'I';
  const manual = !!t.manual;
  const mirrored = mirrorsOf(t);
  return (
    <>
      {drawing}
      <Segmented label="Forma" options={SHAPES} value={sh} onChange={reshape} />
      <div class="card sizes">
        <div class="sizes-line">
          <Modules
            name="Moduli"
            value={s.k}
            hidden={`${s.k * MODULE} cm`}
            min={sh === 'U' ? 2 : 1}
            max={LONGEST}
            set={(k) => modify((u) => (u.k = k))}
          />
          {/* A line has no arm: its buttons stay in their place and cannot be used. */}
          <Modules
            name={sh === 'U' ? 'Bracci' : 'Braccio'}
            value={s.a}
            min={1}
            max={sh === 'I' ? 0 : LONGEST_ARM}
            set={(a) => modify((u) => (u.a = a))}
          />
        </div>
        <div class="sizes-line">
          {MIRRORS.map(([axis, name, icon]) => (
            <button
              key={axis}
              type="button"
              class="flip"
              aria-pressed={mirrored[axis] ? 'true' : 'false'}
              onClick={() => modify((u) => mirror(u, axis))}
            >
              <Icon name={icon} />
              {name}
            </button>
          ))}
        </div>
      </div>
      <div class="card">
        <Switch
          label="Sedie anche sul lato interno"
          checked={t.in !== 0}
          disabled={manual}
          onChange={(on) => change((u) => (u.in = on ? 1 : 0))}
        />
        {headsOf(t).map(({ head, name }) => (
          <Switch key={head} label={name} checked={!!t.h[head]} disabled={manual} onChange={() => toggleHead(head)} />
        ))}
        <Switch label="Manuale" checked={manual} onChange={toggleManual} />
        <Row
          text="Posti per lato"
          value={<Icon name="chevron-right" />}
          popup="dialog"
          disabled={!manual}
          onClick={onSeats}
        />
      </div>
      {actions}
    </>
  );
}

export function TablePanel({ lowered, onCover, svgRef, problem }) {
  // Redraw when ctx changes.
  void rev.value;
  const { S, sel } = ctx;
  const t = S.tables[sel];
  const g = floorGeometry(standing())[sel];
  // The table whose groups are being chosen. Another device sends a new copy of
  // a table it changes, with the same id.
  const [choosing, setChoosing] = useState(null);
  const chooser = !!choosing && (choosing === t || (!!t.id && choosing.id === t.id));
  const body = useRef(null);
  const groupButton = useRef(null);
  // Where the focus goes when the keys open or leave the choice.
  const refocus = useRef(false);
  useLayoutEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    (chooser ? body.current.querySelector('button') : groupButton.current)?.focus();
  }, [chooser]);
  // The table whose seats by side are being chosen, with the sides it had. The
  // popup never writes on another table, nor over a change of shape or mode.
  const [seating, setSeating] = useState(null);
  const same = (other) => other === t || (!!t.id && other.id === t.id);
  const seatsOpen = !!seating && same(seating.table) && !!t.manual && sideCount(t) === seating.sides;
  useLayoutEffect(() => {
    if (seating && !seatsOpen) setSeating(null);
  }, [seating, seatsOpen]);
  const show = (table) => (event) => {
    refocus.current = event?.detail === 0 || !!body.current.closest('.panel').contains(document.activeElement);
    setChoosing(table);
  };

  // The focus goes to the drawing: after the tables are numbered again, the one
  // that had it is another table.
  const remove = (event) => {
    deleteSelected();
    svgRef.current.focus({ preventScroll: true, focusVisible: event.detail === 0 });
  };

  const text = tableText(t, g, floorTables(), resById);
  const res = t.p != null && resById(t.p);
  // A placed group given to another table has no share there.
  const people = res && ((text.part && t.pp) || res.p);
  const room = ROOM_CLASSES[g.r] ?? 'outside';
  const late = lateTables().some((s) => s.i === sel);
  // A number and its word stay on one line.
  const whole = (n, one, many) => <span class="whole">{count(n, one, many)}</span>;
  const places = whole(g.n, 'posto', 'posti');
  const subtitle = res ? (
    <>
      {whole(people, 'persona', 'persone')}
      {res.t && (
        <>
          {' '}
          <span class="unbroken">alle {res.t}</span>
        </>
      )}
      {+people !== g.n && <>, {places}</>}
    </>
  ) : (
    places
  );

  const title = res ? groupName(res.n) : 'Tavolo libero';
  // Red as on the plan.
  const bad = late || problem;
  const badge = <span class={'badge ' + (bad ? 'late' : room)}>{g.id}</span>;
  const tablet = wide.value;
  const drawing = (
    <TableDrawing
      table={t}
      seats={g.ch}
      room={room}
      free={!res}
      bad={bad}
      onHead={toggleHead}
      tallest={DRAWN}
      big={tablet}
    />
  );
  const actions = <Actions table={t} onGroup={show(t)} groupButton={groupButton} onDelete={remove} />;

  const panelOfTable = (
    <Panel
      title={title}
      subtitle={subtitle}
      badge={badge}
      onClose={() => select(-1)}
      focus={panel.value?.focus}
      fallback={() => svgRef.current}
      lowered={lowered}
      onCover={onCover}
      disabled={!!busy.value}
      full={tablet}
      beside={tablet && drawing}
      foot={tablet && !chooser && actions}
    >
      <div class="panel-content" ref={body}>
        {chooser ? (
          <Groups table={t} onDone={show(null)} />
        ) : (
          <>
            {res && <LateNotice id={res.id} />}
            <Controls
              table={t}
              drawing={!tablet && drawing}
              actions={!tablet && actions}
              onSeats={() => setSeating({ table: t, sides: sideCount(t) })}
            />
          </>
        )}
      </div>
    </Panel>
  );
  // Beside the panel, not in it: its keys and its drag are not those of the popup.
  return (
    <>
      {panelOfTable}
      {seatsOpen && (
        <SeatsDialog
          badge={badge}
          name={res && groupName(res.n)}
          room={room}
          free={!res}
          bad={bad}
          onClose={() => setSeating(null)}
        />
      )}
    </>
  );
}
