// "Posti per lato": the seats of each side of a manual table, chosen by hand.
// Nothing is written until OK: what is shown is the floor with a copy of the
// table in its place.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { geometry } from '../../../tables/geom.js';
import { MOST_SEATS } from '../../../tables/sides.js';
import { change, chooseSeats } from '../../actions/tables.js';
import { Icon } from '../../controls/Icon.jsx';
import { useSheetDrag } from '../../controls/sheetDrag.js';
import { useSheetMotion } from '../../controls/sheetMotion.js';
import { Stepper } from '../../controls/Stepper.jsx';
import { ctx, env } from '../../context.js';
import { standing } from '../../plan/atMinute.js';
import { seatsText } from '../../plan/labels.js';
import { wide } from '../../view.js';
import { TableDrawing } from './TableDrawing.jsx';

/** In the order of the sides: the colours are --side-1 and on. */
const COLOURS = ['giallo', 'viola', 'arancio', 'rosa', 'celeste', 'lime', 'blu', 'marrone'];

export function SeatsDialog({ badge, name, room, free, bad, onClose }) {
  const t = ctx.S.tables[ctx.sel];
  const dialog = useRef(null);
  useLayoutEffect(() => dialog.current.showModal(), []);
  const close = () => dialog.current.close();
  useSheetMotion(dialog, '.seats');
  const drag = useSheetDrag(dialog, () => wide.peek(), close);
  /** The numbers pressed here, by side; the others follow the table. */
  const [edits, setEdits] = useState({});

  const indexes = standing() ?? ctx.S.tables.map((_, i) => i);
  if (!indexes.includes(ctx.sel)) indexes.push(ctx.sel);
  /** The sides of the table on the floor at the minute shown, with `table` in its place. */
  const onFloor = (table) =>
    geometry(
      indexes.map((i) => (i === ctx.sel ? table : ctx.S.tables[i])),
      env(),
    )[indexes.indexOf(ctx.sel)];
  const base = onFloor(t).sides();
  const number = (i) => edits[i] ?? base[i].n;
  // A side nobody changed here, or a blocked one, keeps what is stored. A changed
  // number that is the normal one is not a choice.
  const sides = base.map((side, i) => {
    if (side.blocked || number(i) === side.n) return t.sides[i];
    return number(i) === side.normal ? null : number(i);
  });
  const draft = { ...t, sides };
  const found = onFloor(draft);
  const shown = found.sides();

  const step = (i, by) => setEdits((now) => ({ ...now, [i]: (now[i] ?? base[i].n) + by }));
  const confirm = () => {
    close();
    if (base.every((side, i) => side.blocked || number(i) === side.n)) return;
    change((u) => chooseSeats(u, sides, true, true));
  };
  const seats = seatsText(found.n);

  return (
    <dialog class="seats" aria-label="Posti per lato" ref={dialog} onClose={onClose}>
      <div class="panel-grip" {...drag}>
        <div class="panel-handle" aria-hidden="true" />
        <header class="panel-head">
          {badge}
          <div class="panel-title">
            <h2>Posti per lato</h2>
            <p aria-live="polite">{name ? `${name}, ${seats}` : seats}</p>
          </div>
          <button type="button" class="round" aria-label="Chiudi" onClick={close}>
            <Icon name="x" />
          </button>
        </header>
      </div>
      <div class="seats-body">
        <TableDrawing table={draft} seats={found.ch} room={room} free={free} bad={bad} tallest={240} share={0.22} />
        <div class="card seats-rows">
          {shown.map((side, i) => (
            <div key={i} class={side.blocked ? 'row blocked' : 'row'}>
              <i class="swatch" style={{ background: side.blocked ? 'var(--side-none)' : `var(--side-${i + 1})` }} />
              <span class="row-text">
                <span>Lato {COLOURS[i]}</span>
                {side.n > 0 && <small>{Math.round(side.free / side.n)} cm</small>}
              </span>
              <Stepper
                label={`Lato ${COLOURS[i]}`}
                text={side.n}
                less="Togli un posto"
                more="Aggiungi un posto"
                onLess={!side.blocked && side.n > 0 ? () => step(i, -1) : undefined}
                onMore={!side.blocked && side.n < MOST_SEATS ? () => step(i, 1) : undefined}
                repeat
              />
            </div>
          ))}
        </div>
      </div>
      <button type="button" class="pri" onClick={confirm}>
        OK
      </button>
    </dialog>
  );
}
