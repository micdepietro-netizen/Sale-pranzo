// Under the time of a booking: whether there is a table for it, asked to the
// engine while it is written.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ROOMS } from '../../../plan/rooms.js';
import { seatedGeometry } from '../../../evening/seats.js';
import {
  answerOf,
  arranged,
  askable,
  askFit,
  askTimes,
  evening,
  hasTable,
  isPast,
  markFull,
  newWarnings,
  noteAnswer,
  proposeMoves,
  save,
  signature,
  write,
  written,
} from '../../actions/seating.js';
import { proposals } from '../../actions/proposals.js';
import { thePlanner, stockGiven } from '../../planning.js';
import { busy, moving } from '../../view.js';
import { Icon } from '../../controls/Icon.jsx';
import { ctx, env, resById, rev, roomOf } from '../../context.js';

/** Where the table against the wall is, as "Saletta, 8 posti". */
function wallPlace(tables, id) {
  const i = tables.findIndex((t) => t.p === id);
  const seats = seatedGeometry(tables, resById, env(), ctx.S.sim)[i].n;
  return `${ROOMS[roomOf(tables[i])]?.name ?? 'Fuori sala'}, ${seats} posti`;
}

export function TableAnswer({ booking: r, visit, onTime }) {
  // The evening may change while the props stay the same.
  void rev.value;
  const id = r.id;
  const own = hasTable(ctx.S.tables, id);
  const edited = written.has(id);
  const wanted = askable(r) && (edited || !own || answerOf(id) === 'misfit');
  const stock = stockGiven();
  const sig = wanted && stock ? signature(id) : null;
  const [got, setGot] = useState(null);
  const [failed, setFailed] = useState(null);
  const [change, setChange] = useState(null);

  // Leaving the booking saves it.
  useEffect(
    () => () => {
      if (written.delete(id)) save(id, visit).catch((error) => console.warn(error));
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
  const warnings = useMemo(() => (answer?.tables ? newWarnings(answer.tables) : []), [answer]);

  // The list says at once that there is no place.
  useEffect(() => {
    if (!answer) return;
    noteAnswer(id, found);
    markFull(id, !found && !isPast(r));
    // A place for a booking without a table: it gets it when it is left. Not
    // before the evening is arranged, where only what was written is saved.
    if (found && arranged()) written.add(id);
  }, [answer]);

  // The other times come with a second question, dropped when the booking changes.
  const looking = !!answer && !found;
  const [near, setNear] = useState(null);
  useEffect(() => {
    if (!looking) return;
    askTimes(id).then(
      (result) => setNear({ sig, ...result }),
      (error) => {
        if (error.name === 'AbortError') return;
        console.warn(error);
        setNear({ sig, failed: true });
      },
    );
    return () => thePlanner().dropTimes();
  }, [looking, sig]);
  const others = looking && near?.sig === sig ? near : null;
  // A group already here or gone has no other time.
  const timed = r.arr == null && r.left == null;

  // Its table no longer serves: look for a change that moves others.
  // While the tables are being arranged the engine is theirs.
  const arranging = !!busy.value || !!proposals.value?.searching;
  const stuck = own && answer && !found && !arranging;
  useEffect(() => {
    if (!stuck) return;
    const asked = new AbortController();
    proposeMoves(id, asked.signal).then(
      (result) => !asked.signal.aborted && setChange(result),
      (error) => error.name !== 'AbortError' && console.warn(error),
    );
    return () => asked.abort();
  }, [stuck, sig]);

  // What a longer answer adds would move the buttons under a finger: while one
  // is held, and something changed since it was pressed, the line waits.
  const box = useRef(null);
  const now = useRef(sig);
  now.current = sig;
  const [pressed, setPressed] = useState(null);
  useEffect(() => {
    const down = ({ target }) => {
      // The buttons of the answer itself must stay to be clicked.
      if (target.closest?.('.panel button') && !box.current?.contains(target)) setPressed({ sig: now.current });
    };
    const up = () => setPressed(null);
    addEventListener('pointerdown', down, true);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    return () => {
      removeEventListener('pointerdown', down, true);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
    };
  }, []);
  const asking = !!sig && failed !== sig;
  const blank = asking && (!answer || (!!pressed && pressed.sig !== sig));

  // While it is asked again the answer keeps its room.
  const pending = blank || (asking && looking && timed && !others);
  const height = useRef(0);
  // A booking opened without a table is asked at once: its line has its room from
  // the start, as the sheet keeps the height it opens with.
  const expected = useRef(wanted && !own);
  useLayoutEffect(() => {
    if (!pending) height.current = box.current?.offsetHeight ?? 0;
  });

  const proposed = stuck && change?.sig === evening(id) ? change : null;
  const said = (list) =>
    list.map((w) => (
      <p key={w} class="answer-warning">
        {w}
      </p>
    ));

  /** What there is to say, or null. */
  function line() {
    if (failed === sig) return <p class="quiet">Non sono riuscito a controllare se c’è posto.</p>;
    if (blank) return null;
    if (found) {
      return (
        <>
          <p class="answer-yes">
            <Icon name="check" />
            C'è posto alle {r.t}
          </p>
          {said(warnings)}
        </>
      );
    }
    return (
      <>
        <p class="answer-no">
          <span class="alert-mark" aria-hidden="true">
            !
          </span>
          {own
            ? `Alle ${r.t} il suo tavolo non va più bene`
            : isPast(r)
              ? `Le ${r.t} sono già passate`
              : `Alle ${r.t} è tutto pieno`}
        </p>
        {timed && !others && <p class="answer-hint">Cerco altre ore...</p>}
        {others?.times?.length > 0 && (
          <>
            <p class="answer-hint">C'è posto a queste ore:</p>
            <div class="answer-times">
              {others.times.map((time) => (
                <button type="button" key={time} onClick={() => onTime(time)}>
                  {time}
                </button>
              ))}
            </div>
          </>
        )}
        {others?.times?.length === 0 && (
          <p class="answer-hint">
            {others.complete
              ? 'In tutta la serata non c’è un’altra ora libera.'
              : 'Non ho trovato un’altra ora libera.'}
          </p>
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
                write(answer.tables, visit);
              }}
            >
              Usa il tavolo al muro
            </button>
          </div>
        )}
        {proposed && (
          <>
            {said(newWarnings(proposed.proposal.tables))}
            <button type="button" class="answer-moves" onClick={() => (moving.value = { ...proposed, visit })}>
              Vedi chi cambia tavolo
            </button>
          </>
        )}
      </>
    );
  }

  // Without the number of tables nothing is asked and nothing is said.
  if (!askable(r) || !stock || !wanted) return null;
  const room = pending && height.current ? { minHeight: `${height.current}px` } : undefined;
  const soon = blank && !room && expected.current && (
    <p class="answer-yes" style={{ visibility: 'hidden' }}>
      <Icon name="check" />
      &nbsp;
    </p>
  );
  const content = soon || line();
  if (!content && !room) return null;
  return (
    <div class="table-answer" role="status" ref={box} style={room}>
      {content}
    </div>
  );
}
