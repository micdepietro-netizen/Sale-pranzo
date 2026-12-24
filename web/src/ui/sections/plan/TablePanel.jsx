// What can be seen and changed of the touched table.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { MODULE, shape } from '../../../tables/shape.js';
import { change, deleteSelected, modify, rotate, select } from '../../actions/tables.js';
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
import { headsOf, TableDrawing } from './TableDrawing.jsx';
import { Presence } from '../bookings/Presence.jsx';

const ROOM_CLASSES = ['saletta', 'rettangolare', 'quadrata'];
const LONGEST = 14;
const LONGEST_ARM = 10;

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

const assign = (id) =>
  change((t) => {
    t.p = id;
    delete t.pp;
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
    <div class="card">
      <Row icon="chevron-left" text="Indietro" onClick={onDone} />
      <Row icon={chosen === null ? 'check' : null} text="Nessuna" onClick={() => choose(null)} />
      {ctx.S.res.map((r) => (
        <Row
          key={r.id}
          icon={chosen === r.id ? 'check' : null}
          text={groupName(r.n)}
          note={count(r.p, 'persona', 'persone')}
          value={at(r.id)}
          onClick={() => choose(r.id)}
        />
      ))}
    </div>
  );
}

function Controls({ table: t, seats, room, free, onGroup, groupButton, onDelete }) {
  const tablet = wide.value;
  const s = shape(t);
  const sh = t.sh || 'I';
  const length = `${s.k * MODULE} cm`;
  const lengthEnds = {
    onLess: s.k > (sh === 'U' ? 2 : 1) ? () => modify((u) => u.k--) : undefined,
    onMore: s.k < LONGEST ? () => modify((u) => u.k++) : undefined,
  };
  const drawing = <TableDrawing table={t} seats={seats} room={room} free={free} onHead={toggleHead} />;
  const arm = sh === 'U' ? 'Bracci' : 'Braccio';
  const ends = headsOf(t);
  return (
    <>
      {tablet ? (
        <>
          {drawing}
          <Stepper
            label="Lunghezza"
            text={
              <>
                {count(s.k, 'modulo', 'moduli')}
                <span class="sr-only">, {length}</span>
              </>
            }
            {...MODULES}
            {...lengthEnds}
          />
        </>
      ) : (
        <Stepper label="Lunghezza" text={length} {...MODULES} {...lengthEnds}>
          {drawing}
        </Stepper>
      )}
      <Segmented label="Forma" options={SHAPES} value={sh} onChange={reshape} />
      {(sh !== 'I' || (tablet && ends.length > 0)) && (
        <div class="card">
          {sh !== 'I' && (
            <>
              <div class="row">
                <span class="stepper-name" aria-hidden="true">
                  {arm}
                </span>
                <Stepper
                  label={arm}
                  text={`${s.a * MODULE} cm`}
                  {...MODULES}
                  onLess={s.a > 1 ? () => modify((u) => (u.a = s.a - 1)) : undefined}
                  onMore={s.a < LONGEST_ARM ? () => modify((u) => (u.a = s.a + 1)) : undefined}
                />
              </div>
              <Switch
                label="Sedie anche sul lato interno"
                checked={t.in !== 0}
                onChange={(on) => change((u) => (u.in = on ? 1 : 0))}
              />
              {sh === 'L' && (
                <Row icon="flip-horizontal-2" text="Specchia" onClick={() => modify((u) => (u.mir = u.mir ? 0 : 1))} />
              )}
            </>
          )}
          {tablet &&
            ends.map(({ head, name }) => (
              <Switch key={head} label={name} checked={!!t.h[head]} onChange={() => toggleHead(head)} />
            ))}
        </div>
      )}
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
    </>
  );
}

export function TablePanel({ lowered, onCover, svgRef }) {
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
  const show = (table) => (event) => {
    refocus.current = event?.detail === 0 || !!body.current.contains(document.activeElement);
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
      {res.t && ' alle ' + res.t}
      {+people !== g.n && <>, {places}</>}
    </>
  ) : (
    places
  );

  return (
    <Panel
      title={res ? groupName(res.n) : 'Tavolo libero'}
      subtitle={subtitle}
      badge={<span class={'badge ' + (late ? 'late' : room)}>{g.id}</span>}
      onClose={() => select(-1)}
      focus={panel.value?.focus}
      fallback={() => svgRef.current}
      lowered={lowered}
      onCover={onCover}
      disabled={!!busy.value}
    >
      <div class="panel-content" ref={body}>
        {chooser ? (
          <Groups table={t} onDone={show(null)} />
        ) : (
          <>
            {res && <Presence id={res.id} />}
            <Controls
              table={t}
              seats={g.ch}
              room={room}
              free={!res}
              onGroup={show(t)}
              groupButton={groupButton}
              onDelete={remove}
            />
          </>
        )}
      </div>
    </Panel>
  );
}
