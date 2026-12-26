// The saved evenings: save, open, delete.
import { Glued } from '../../controls/Glued.jsx';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { isChanged, isOpen, isUnsaved } from '../../../state/evenings.js';
import { open, remove } from '../../actions/evenings.js';
import { ask } from '../../controls/Confirm.jsx';
import { Icon } from '../../controls/Icon.jsx';
import { ctx, rev } from '../../context.js';
import { live, sharing } from '../../live/state.js';
import { busy } from '../../view.js';
import { groupsLabel, listDay } from './dates.js';
import { EveningCard } from './EveningCard.jsx';
import { attempt, card, createNew, openName, problem, saveOpen, useEvenings, when } from './evenings.js';

/** Width of "Elimina" behind a row, and the movement that makes a swipe. */
const ACTION = 96;
const SLOP = 10;

/**
 * A row that a finger drags to the left to show "Elimina". The stylesheet
 * leaves vertical movements to the browser, which then cancels the pointer.
 */
function Evening({ evening, current, changed, revealed, onReveal, onOpen, onEdit, onDelete }) {
  const { name, savedAt, by, date, groups } = evening;
  // The day of the evening; one saved before dates says when it was saved.
  const note = date
    ? [listDay(date), groups !== undefined && groupsLabel(groups), by && `da ${by}`]
    : [savedAt && `salvata ${when(savedAt)}${by ? ` da ${by}` : ''}`];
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
          {note.some(Boolean) && (
            <small>
              <Glued text={note.filter(Boolean).join(' · ')} />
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
          <span class="evening-end">
            <b class="evening-current">aperta</b>
            {changed && (
              <button type="button" class="mini" disabled={!!busy.value} onClick={(e) => onOpen(e.currentTarget)}>
                Ripristina
              </button>
            )}
            {/* Over the whole row. */}
            <button type="button" class="evening-tap" aria-label="Cambia data o nome" onClick={onEdit} />
          </span>
        ) : (
          // The whole row opens: the arrow only says so.
          <button
            type="button"
            class="evening-tap evening-go"
            aria-label="Apri"
            disabled={!!busy.value}
            onClick={(e) => onOpen(e.currentTarget)}
          >
            <Icon name="chevron-right" />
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
  // Left behind, the card does not come back with the page.
  useEffect(() => () => (card.value = null), []);
  const [revealed, setRevealed] = useState(null);
  const rows = useRef(null);

  const top = useRef(null);
  const close = () => {
    card.value = null;
    requestAnimationFrame(() => top.current?.querySelector(':scope > .pri')?.focus({ preventScroll: true }));
  };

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
    // The card was about the evening that is being left.
    card.value = null;
    if (!(await attempt(() => open(other)))) return;
    // The button that had the focus is gone.
    requestAnimationFrame(() => row.focus({ preventScroll: true }));
  };

  const onDelete = async (other) => {
    const yes = await ask(
      live.api
        ? { title: `Eliminare la serata «${other}» per tutti i dispositivi?`, action: 'Elimina', danger: true }
        : {
            title: `Eliminare la serata «${other}»?`,
            text: 'La pianta e l’elenco salvati non si potranno recuperare.',
            action: 'Elimina',
            danger: true,
          },
    );
    if (!yes) return;
    setRevealed(null);
    if (!(await attempt(() => remove(other)))) return;
    // The row had the focus, and is gone. Not the field: a phone would raise its keyboard.
    requestAnimationFrame(() => rows.current?.querySelector('.evening-menu')?.focus({ preventScroll: true }));
  };

  return (
    <div ref={top}>
      {card.value ? (
        <EveningCard
          // Another evening opened by other means has a card of its own.
          key={card.value === 'open' ? `open ${ctx.S.name}` : 'new'}
          current={card.value === 'open' ? { name: ctx.S.name, date: ctx.S.sim.date } : null}
          names={evenings.map((e) => e.name)}
          onDone={async (name, date) => {
            const done = card.value === 'open' ? saveOpen : createNew;
            if (await done(name, date)) close();
          }}
          onCancel={close}
        />
      ) : (
        <button type="button" class="pri" disabled={!!busy.value} onClick={() => (card.value = 'new')}>
          <Icon name="plus" />
          Nuova serata
        </button>
      )}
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
                onEdit={() => (card.value = 'open')}
                onDelete={() => onDelete(e.name)}
              />
            ))}
          </ul>
          <p class="more-hint">
            Scorri una serata verso sinistra per eliminarla.
            {opened && ' Tocca quella aperta per cambiare data o nome.'}
          </p>
        </>
      ) : (
        <div class="empty">
          <p class="empty-title">Nessuna serata salvata</p>
        </div>
      )}
    </div>
  );
}
