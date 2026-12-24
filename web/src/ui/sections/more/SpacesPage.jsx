// Minimum spaces, the two rules that go with them, and the rooms.
import { floorGeometry, standing } from '../../plan/atMinute.js';
import { useState } from 'preact/hooks';
import { decimal } from '../../../core/format.js';
import { ROOMS } from '../../../plan/rooms.js';
import { flushSpacing, setSpacing } from '../../actions/spacing.js';
import { Row } from '../../controls/Rows.jsx';
import { Stepper } from '../../controls/Stepper.jsx';
import { Switch } from '../../controls/Switch.jsx';
import { ctx, rev } from '../../context.js';
import { busy } from '../../view.js';
import { SpacesDrawing } from './SpacesDrawing.jsx';

const STEP = 5;
/** [field, name, note, least, most, button for less, button for more], in centimeters. */
const SPACES = [
  ['chair', 'Sedia occupata', 'profondità', 30, 80, 'Sedia meno profonda', 'Sedia più profonda'],
  ['seat', 'Tra le sedie', 'passaggio tra due tavoli', 20, 150, 'Meno spazio tra le sedie', 'Più spazio tra le sedie'],
  ['side', 'Sul lato', 'passaggio senza sedie', 20, 150, 'Meno spazio sul lato', 'Più spazio sul lato'],
  ['wallc', 'Dietro, contro il muro', '', 0, 100, 'Meno spazio contro il muro', 'Più spazio contro il muro'],
  ['main', 'Corsia dagli ingressi', '', 60, 180, 'Corsia più stretta', 'Corsia più larga'],
];
const PARTY = [
  ['frow', 'Festa: tra le file', '', 20, 150, 'Meno spazio tra le file', 'Più spazio tra le file'],
  ['fside', 'Festa: ai lati', '', 20, 150, 'Meno spazio ai lati', 'Più spazio ai lati'],
];
const NAMES = Object.fromEntries([...SPACES, ...PARTY].map(([key, name]) => [key, name]));
const CLASSES = ['saletta', 'rettangolare', 'quadrata'];

/** The value of a field as the calculations read it. */
const valueOf = (p, key) => (key === 'side' ? p.side || 35 : p[key] || 0);

function Space({ field: [key, name, note, least, most, less, more], hot, onHot }) {
  const value = valueOf(ctx.S.p, key);
  const step = (by) => () => setSpacing(key, Math.min(most, Math.max(least, value + by)));
  return (
    <div class={hot === key ? 'space marked' : 'space'} onPointerDown={() => onHot(key)} onFocusIn={() => onHot(key)}>
      <span class="row-text" aria-hidden="true">
        {name}
        {note && <small>{note}</small>}
      </span>
      <Stepper
        label={name}
        text={`${value} cm`}
        less={less}
        more={more}
        onLess={value > least ? step(-STEP) : undefined}
        onMore={value < most ? step(STEP) : undefined}
        repeat
        onRelease={flushSpacing}
      />
    </div>
  );
}

function RoomSizes() {
  return (
    <>
      <h3 class="more-group">Sale</h3>
      <div class="card">
        {ROOMS.map((r, i) => {
          // Of an evening with times, the tables standing at the minute shown.
          const indexes = standing();
          const all = floorGeometry(indexes);
          const own = (indexes ? indexes.map((k) => all[k]) : all).filter((g) => g.r === i);
          const seats = own.reduce((sum, g) => sum + g.n, 0);
          const holds = `${own.length} ${own.length === 1 ? 'tavolo' : 'tavoli'}, ${seats} ${seats === 1 ? 'coperto' : 'coperti'}`;
          const each = seats ? `${decimal((r.w * r.h) / 1e4 / seats, 1)} m² a coperto` : '';
          return (
            <div key={r.k} class={'room-size ' + CLASSES[i]}>
              <Row
                text={
                  <>
                    <i class="room-dot" aria-hidden="true" />
                    {r.name}
                  </>
                }
                note={
                  <>
                    {`${decimal(r.w / 100, 2)} × ${decimal(r.h / 100, 2)} m, ${r.mq} m²`}
                    {each && <span class="each">{each}</span>}
                    <span class="each">{holds}</span>
                  </>
                }
              />
            </div>
          );
        })}
      </div>
    </>
  );
}

export function SpacesPage() {
  void rev.value;
  const { p } = ctx.S;
  const [hot, setHot] = useState(null);
  const rules = (key) => (on) => {
    if (busy.peek()) return;
    p[key] = on;
    ctx.refresh();
  };
  const row = (field) => <Space key={field[0]} field={field} hot={hot} onHot={setHot} />;
  const label = hot ? `Spazi in scala, evidenziato: ${NAMES[hot]}` : 'Spazi in scala';
  return (
    <div class="spaces">
      <div class="card drawing-card">
        <SpacesDrawing p={{ ...p, side: valueOf(p, 'side'), wallc: valueOf(p, 'wallc') }} hot={hot} label={label} />
      </div>
      <fieldset class="card space-list" disabled={!!busy.value}>
        {SPACES.map(row)}
      </fieldset>
      <div class="spaces-rest">
        <fieldset class="card" disabled={!!busy.value}>
          <Switch
            label="Regole da festa"
            note={`${p.frow} cm tra le file, ${p.fside} cm ai lati, senza corsia`}
            checked={!!p.party}
            onChange={rules('party')}
          />
          {p.party && PARTY.map(row)}
          <Switch
            label="Tavoli contro il muro"
            note="solo per «Capienza massima»"
            checked={!!p.wall}
            onChange={rules('wall')}
          />
        </fieldset>
        <RoomSizes />
      </div>
    </div>
  );
}
