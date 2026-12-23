// The saved evenings: save, open, delete.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { open, remove } from '../../actions/evenings.js';
import { ask } from '../../controls/Confirm.jsx';
import { Icon } from '../../controls/Icon.jsx';
import { ctx, rev } from '../../context.js';
import { live } from '../../live/state.js';
import { attempt, openName, problem, useEvenings, when } from './evenings.js';
import { SaveButton } from './SaveButton.jsx';

/** Width of "Elimina" behind a row, and the movement that makes a swipe. */
const ACTION = 96;
const SLOP = 10;

/**
 * A row that a finger drags to the left to show "Elimina". The stylesheet
 * leaves vertical movements to the browser, which then cancels the pointer.
 */
function Evening({ evening, current, revealed, onReveal, onDelete }) {
  const { name, savedAt, by } = evening;
  const [drag, setDrag] = useState(null);
  const start = useRef(null);
  const action = useRef(null);
  const menu = useRef(null);
  // Set when the keys asked for "Elimina": the focus goes there.
  const wanted = useRef(false);
  // At once, so that a second press of Enter finds it.
  useLayoutEffect(() => {
    if (revealed && wanted.current) action.current.focus();
    wanted.current = false;
  }, [revealed]);

  const onPointerDown = (e) => {
    if (e.button === 0) start.current = { x: e.clientX, y: e.clientY, from: revealed ? -ACTION : 0, moved: false };
  };
  const onPointerMove = (e) => {
    const s = start.current;
    if (!s) return;
    const dx = e.clientX - s.x;
    if (!s.moved) {
      if (Math.abs(dx) < SLOP || Math.abs(dx) < Math.abs(e.clientY - s.y)) return;
      s.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    s.at = Math.min(0, Math.max(-ACTION, s.from + dx));
    setDrag(s.at);
  };
  const onPointerUp = () => {
    const s = start.current;
    start.current = null;
    if (!s?.moved) return;
    setDrag(null);
    onReveal(s.at < -ACTION / 2);
  };
  const onPointerCancel = () => {
    start.current = null;
    setDrag(null);
  };
  const onKeyDown = (e) => {
    if (e.key !== 'Escape' || !revealed) return;
    onReveal(false);
    menu.current.focus();
  };
  const offset = drag ?? (revealed ? -ACTION : 0);
  return (
    <li class="evening" onKeyDown={onKeyDown}>
      <button type="button" class="evening-delete" ref={action} hidden={!offset} onClick={onDelete}>
        Elimina
      </button>
      <div
        class={drag === null ? 'evening-row' : 'evening-row dragged'}
        style={{ transform: `translateX(${offset}px)` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        <span class="row-text">
          <span class="evening-name-text">{name}</span>
          {savedAt && (
            <small>
              salvata {when(savedAt)}
              {by && ` da ${by}`}
            </small>
          )}
        </span>
        <button
          type="button"
          class="evening-menu"
          ref={menu}
          aria-label={'Altre azioni per ' + name}
          aria-expanded={revealed ? 'true' : 'false'}
          onClick={() => {
            wanted.current = !revealed;
            onReveal(!revealed);
          }}
        >
          <Icon name="ellipsis" />
        </button>
        {current ? (
          <b class="evening-current">aperta</b>
        ) : (
          <button type="button" class="mini" onClick={() => attempt(() => open(name))}>
            Apri
          </button>
        )}
      </div>
    </li>
  );
}

export function EveningsPage() {
  void rev.value;
  const evenings = useEvenings();
  const current = openName();
  const [name, setName] = useState(ctx.S.name);
  useEffect(() => setName(ctx.S.name), [ctx.S.name]);
  const [revealed, setRevealed] = useState(null);
  const rows = useRef(null);

  const onDelete = async (other) => {
    const yes = await ask(
      live.api
        ? { title: `Eliminare la serata «${other}» per tutti i dispositivi?`, action: 'Elimina' }
        : {
            title: `Eliminare la serata «${other}»?`,
            text: 'La pianta e l’elenco salvati non si potranno recuperare.',
            action: 'Elimina',
          },
    );
    if (!yes) return;
    setRevealed(null);
    if (!(await attempt(() => remove(other)))) return;
    // The row had the focus, and is gone. Not the field: a phone would raise its keyboard.
    requestAnimationFrame(() => rows.current?.querySelector('.evening-menu')?.focus({ preventScroll: true }));
  };

  return (
    <>
      <div class="card evening-save">
        <form aria-label="Salva la serata">
          <input
            type="text"
            aria-label="Nome della serata"
            value={name}
            onInput={(e) => setName(e.currentTarget.value)}
          />
          <SaveButton type="submit" class="primary" name={name} />
        </form>
        <p class="more-hint">Salva pianta ed elenco con questo nome.</p>
      </div>
      <p class="more-problem" role="alert">
        {problem.value}
      </p>
      <div class="shared-head">
        <h3 class="more-group">{live.api ? 'Sul server' : 'Su questo dispositivo'}</h3>
        {live.api && <span>le vedono tutti</span>}
      </div>
      {evenings.length ? (
        <>
          <ul class="card evenings" ref={rows}>
            {evenings.map((e) => (
              <Evening
                key={e.name}
                evening={e}
                current={e.name === current}
                revealed={revealed === e.name}
                onReveal={(yes) => setRevealed(yes ? e.name : null)}
                onDelete={() => onDelete(e.name)}
              />
            ))}
          </ul>
          <p class="more-hint">Scorri una serata verso sinistra per eliminarla.</p>
        </>
      ) : (
        <p class="more-hint">Nessuna serata salvata</p>
      )}
    </>
  );
}
