// The saved evenings: save, open, delete.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { isChanged, isOpen, isUnsaved } from '../../../state/evenings.js';
import { open, remove } from '../../actions/evenings.js';
import { ask } from '../../controls/Confirm.jsx';
import { Icon } from '../../controls/Icon.jsx';
import { ctx, rev } from '../../context.js';
import { live, sharing } from '../../live/state.js';
import { busy } from '../../view.js';
import { attempt, openName, problem, useEvenings, when } from './evenings.js';
import { SaveButton } from './SaveButton.jsx';

/** Width of "Elimina" behind a row, and the movement that makes a swipe. */
const ACTION = 96;
const SLOP = 10;

/**
 * A row that a finger drags to the left to show "Elimina". The stylesheet
 * leaves vertical movements to the browser, which then cancels the pointer.
 */
function Evening({ evening, current, changed, revealed, onReveal, onOpen, onDelete }) {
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
  // A quick swipe would be taken for a fling, which swallows the next tap, on
  // "Elimina". The pointer move comes first and has said it is a swipe.
  const onTouchMove = (e) => {
    if (start.current?.moved) e.preventDefault();
  };
  const onKeyDown = (e) => {
    if (e.key !== 'Escape' || !revealed) return;
    onReveal(false);
    menu.current.focus();
  };
  const offset = drag ?? (revealed ? -ACTION : 0);
  return (
    <li class={revealed && drag === null ? 'evening revealed' : 'evening'} tabIndex={-1} onKeyDown={onKeyDown}>
      <button
        type="button"
        class={drag === null ? 'evening-delete' : 'evening-delete dragged'}
        ref={action}
        hidden={!offset}
        style={{ transform: `translateX(${ACTION + offset}px)` }}
        onClick={onDelete}
      >
        Elimina
      </button>
      <div
        class="evening-row"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onTouchMove={onTouchMove}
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
        {current && !changed ? (
          <b class="evening-current">aperta</b>
        ) : (
          <button type="button" class="mini" disabled={!!busy.value} onClick={(e) => onOpen(e.currentTarget)}>
            {current ? 'Ripristina' : 'Apri'}
          </button>
        )}
      </div>
    </li>
  );
}

export function EveningsPage() {
  void rev.value;
  const evenings = useEvenings();
  // The server's open evening is always saved; this device's may have changed.
  const current = live.api ? openName() : ctx.S.name;
  const opened = live.api ? !!current : isOpen(ctx.S);
  const changed = !live.api && isChanged(ctx.S);
  const [name, setName] = useState(ctx.S.name);
  // Before the page can be typed in, or a late first run would undo what was typed.
  useLayoutEffect(() => setName(ctx.S.name), [ctx.S.name]);
  const [revealed, setRevealed] = useState(null);
  const rows = useRef(null);

  const onOpen = async (other, from) => {
    const row = from.closest('li');
    const question =
      opened && other === current
        ? {
            title: `Ripristinare «${other}»?`,
            text: 'Le modifiche alla pianta e all’elenco fatte dopo il salvataggio si perdono.',
            action: 'Ripristina',
          }
        : !sharing() &&
          isUnsaved(ctx.S) && {
            title: `Aprire «${other}»?`,
            text: 'Hai modifiche non salvate. Aprire lo stesso?',
            action: 'Apri',
          };
    if (question && !(await ask(question))) return;
    setRevealed(null);
    if (!(await attempt(() => open(other)))) return;
    // The button that had the focus is gone.
    requestAnimationFrame(() => row.focus({ preventScroll: true }));
  };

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
          <SaveButton type="submit" class="primary" name={name} onSaved={setName} />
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
                current={opened && e.name === current}
                changed={changed}
                revealed={revealed === e.name}
                onReveal={(yes) => setRevealed(yes ? e.name : null)}
                onOpen={(from) => onOpen(e.name, from)}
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
