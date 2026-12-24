// Who changes table to make room, before it is done. Used by "Disponi i tavoli"
// and by "Prenotazioni": it reads the evening on screen, which the proposal is
// about, and changes nothing by itself.
import { useState } from 'preact/hooks';
import { tableNames } from '../../../evening/names.js';
import { ROOMS } from '../../../plan/rooms.js';
import { presence } from '../../../evening/now.js';
import { modulesOf } from '../../../tables/shape.js';
import { Icon } from '../../controls/Icon.jsx';
import { Panel } from '../../controls/Panel.jsx';
import { ctx, env, resById, rev } from '../../context.js';
import { presentMinute } from '../../moment.js';
import { wide } from '../../view.js';

const CLASSES = { S: 'saletta', R: 'rettangolare', Q: 'quadrata' };
const roomClass = (name) => CLASSES[ROOMS.find((r) => name.startsWith(r.k))?.k];

/** The names of the tables of each group, without repeats. */
function namesByGroup(tables) {
  const names = tableNames(tables, env());
  const out = new Map();
  tables.forEach((t, i) => {
    if (t.p != null) out.set(t.p, (out.get(t.p) ?? new Set()).add(names[i]));
  });
  return out;
}

/** Whether every table of 80 x 80 of the proposal already stands where it is wanted. */
const standStill = (now, then) => {
  const corners = (tables) => tables.flatMap((t) => modulesOf(t).map(([x, y]) => `${x},${y}`));
  const places = new Set(corners(now));
  return corners(then).every((c) => places.has(c));
};

const chips = (names) => (
  <span class="who-tables">
    {[...names].map((n) => (
      <i key={n} class={roomClass(n)}>
        {n}
      </i>
    ))}
  </span>
);

/** From where to where; the names may be the same, as they follow the position. */
function Change({ from, to }) {
  const names = [...from].join(' e ');
  if (names === [...to].join(' e ')) return <span class="who-same">resta {names}, in un altro punto</span>;
  return (
    <>
      {chips(from)}
      <Icon name="arrow-right" />
      <span class="sr-only">va a</span>
      {chips(to)}
    </>
  );
}

const people = (r) => `${r.p} persone${r.t ? ` alle ${r.t}` : ''}`;

/**
 * @param {{proposal:{tables:object[],changes:{id:number}[]},onConfirm:()=>void,onCancel:()=>void}} props
 *   proposal: as updateEvening returns it; given: the groups who got a table
 *   at once, before the list, and keep it whatever is chosen
 */
export function WhoMoves({ proposal, given = [], onConfirm, onCancel }) {
  // Redraw when ctx changes.
  void rev.value;
  const [focus] = useState({});
  const was = namesByGroup(ctx.S.tables);
  const will = namesByGroup(proposal.tables);
  const moved = proposal.changes.map((c) => resById(c.id)).filter(Boolean);
  const entering = [...will.keys()]
    .filter((id) => !was.has(id))
    .map(resById)
    .filter(Boolean);
  const title = moved.length === 1 ? 'Cambia tavolo 1 gruppo' : `Cambiano tavolo ${moved.length} gruppi`;
  const got = given.map(resById).filter(Boolean);
  const [first] = entering;
  const now = presentMinute();
  const seated = now !== null && moved.some((r) => presence(r, ctx.S.sim, now) === 'here');
  const who = !first ? '' : entering.length === 1 ? first.n : `${entering.length} gruppi`;
  const reason = !first
    ? undefined
    : entering.length === 1
      ? `Per far posto a ${first.n}, ${people(first)}`
      : `Per far posto a ${entering.map((r) => r.n).join(', ')}`;
  return (
    <Panel title={title} subtitle={reason} docked={wide.value} onClose={onCancel} focus={focus}>
      <div class="panel-content who-moves">
        <ul class="card">
          {moved.map((r) => (
            <li key={r.id}>
              <span class="who-name">
                <b>{r.n}</b>
                <small>{people(r)}</small>
              </span>
              <Change from={was.get(r.id) ?? []} to={will.get(r.id) ?? []} />
            </li>
          ))}
          {entering.map((r) => (
            <li key={r.id}>
              <span class="who-name">
                <b>{r.n}</b>
                <small>finora senza tavolo</small>
              </span>
              {chips(will.get(r.id))}
            </li>
          ))}
        </ul>
        <p class="who-note">
          {seated ? '' : 'Nessuno di loro è già seduto. '}
          {standStill(ctx.S.tables, proposal.tables) ? 'I tavoli restano dove sono.' : 'Alcuni tavoli vanno spostati.'}
        </p>
        {got.length > 0 && (
          <p class="who-note">
            {got.map((r) => r.n).join(', ')} {got.length > 1 ? 'hanno' : 'ha'} già avuto un tavolo.
          </p>
        )}
        <button type="button" class="pri" onClick={onConfirm}>
          {who ? `Cambia e aggiungi ${who}` : 'Cambia tavolo'}
        </button>
        <button type="button" class="second" onClick={onCancel}>
          Annulla, lascia tutto com’è
        </button>
      </div>
    </Panel>
  );
}
