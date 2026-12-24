// Under the time of a booking: whether there is a table for it, asked to the
// engine while it is written.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { ROOMS } from '../../../plan/rooms.js';
import { geometry } from '../../../tables/geom.js';
import {
  askable,
  askFit,
  hasTable,
  markFull,
  moving,
  newWarnings,
  proposeMoves,
  save,
  signature,
  write,
  written,
} from '../../actions/seating.js';
import { thePlanner, stockGiven } from '../../planning.js';
import { Icon } from '../../controls/Icon.jsx';
import { ctx, env, rev, roomOf } from '../../context.js';

/** Where the table against the wall is, as "Saletta, 8 posti". */
function wallPlace(tables, id) {
  const i = tables.findIndex((t) => t.p === id);
  const seats = geometry(tables, env())[i].n;
  return `${ROOMS[roomOf(tables[i])]?.name ?? 'Fuori sala'}, ${seats} posti`;
}

export function TableAnswer({ booking: r, onTime }) {
  // The evening may change while the props stay the same.
  void rev.value;
  const id = r.id;
  const own = hasTable(ctx.S.tables, id);
  const edited = written.has(id);
  const wanted = askable(r) && (edited || !own);
  const stock = stockGiven();
  const sig = wanted && stock ? signature(id) : null;
  const [got, setGot] = useState(null);
  const [failed, setFailed] = useState(null);
  const [change, setChange] = useState(null);

  // Leaving the booking saves it.
  useEffect(
    () => () => {
      if (written.delete(id)) save(id).catch((error) => console.warn(error));
    },
    [id],
  );
  useEffect(() => {
    if (!sig) return;
    // A held button asks once it rests.
    const timer = setTimeout(() => {
      askFit(id).then(setGot, (error) => {
        console.warn(error);
        setFailed(sig);
      });
    }, 150);
    return () => clearTimeout(timer);
  }, [sig]);

  // An answer to an older question is dropped.
  const answer = got && got.sig === sig ? got.answer : null;
  const found = !!answer?.tables && !answer.wall;
  // A booking that only was opened says nothing of a place it was not given.
  const show = answer && (edited || !found);
  const warnings = useMemo(() => (show && answer.tables ? newWarnings(answer.tables) : []), [answer, show]);

  // The list says at once that there is no place.
  useEffect(() => {
    if (answer) markFull(id, !found);
  }, [answer]);

  // Its table no longer serves: look for a change that moves others.
  const stuck = own && answer && !found;
  useEffect(() => {
    if (!stuck) return;
    let on = true;
    proposeMoves(id).then(
      (result) => on && setChange(result),
      (error) => error.name !== 'AbortError' && console.warn(error),
    );
    return () => {
      on = false;
      thePlanner().cancel();
    };
  }, [stuck, sig]);

  const proposed = stuck && change?.sig === sig ? change : null;
  const said = (list) =>
    list.map((w) => (
      <p key={w} class="answer-warning">
        {w}
      </p>
    ));
  if (!wanted) return null;
  if (!stock) {
    return <p class="table-answer quiet">Per sapere se c'è posto indica i tavoli disponibili in "Disponi i tavoli".</p>;
  }
  if (failed === sig) return <p class="table-answer quiet">Non sono riuscito a controllare se c'è posto.</p>;
  if (!show) return null;
  if (found) {
    return (
      <div class="table-answer" role="status">
        <p class="answer-yes">
          <Icon name="check" />
          C'è posto alle {r.t}
        </p>
        {said(warnings)}
      </div>
    );
  }
  return (
    <div class="table-answer" role="status">
      <p class="answer-no">
        <span class="alert-mark" aria-hidden="true">
          !
        </span>
        {own ? `Alle ${r.t} il suo tavolo non va più bene` : `Alle ${r.t} è tutto pieno`}
      </p>
      {answer.times.length > 0 && (
        <>
          <p class="answer-hint">C'è posto a queste ore:</p>
          <div class="answer-times">
            {answer.times.map((time) => (
              <button type="button" key={time} onClick={() => onTime(time)}>
                {time}
              </button>
            ))}
          </div>
        </>
      )}
      {answer.wall && (
        <div class="answer-wall">
          <b>Alle {r.t} solo con un lato contro il muro</b>
          <p>{wallPlace(answer.tables, id)}. Sul lato del muro non si siede nessuno.</p>
          {said(warnings)}
          <button
            type="button"
            onClick={() => {
              // The evening changed since the answer: it is asked again.
              if (signature(id) !== got.sig) return setGot(null);
              written.delete(id);
              write(answer.tables);
            }}
          >
            Usa il tavolo al muro
          </button>
        </div>
      )}
      {proposed && (
        <>
          {said(newWarnings(proposed.proposal.tables))}
          <button type="button" class="answer-moves" onClick={() => (moving.value = proposed)}>
            Vedi chi cambia tavolo
          </button>
        </>
      )}
    </div>
  );
}
