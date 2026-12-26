// The list of reservations, with the panel of the touched one.
import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { formatReservations, parseReservations } from '../../../reservations/model.js';
import {
  add,
  columnsOf,
  example,
  flushCount,
  groupByTime,
  listFromPlan,
  remove,
  replace,
  sorted,
} from '../../actions/bookings.js';
import { ArrangeButton } from '../../controls/ArrangeButton.jsx';
import { ask } from '../../controls/Confirm.jsx';
import { useGlass } from '../../controls/glass.js';
import { Icon } from '../../controls/Icon.jsx';
import { Menu } from '../../controls/Menu.jsx';
import { Panel } from '../../controls/Panel.jsx';
import { Row } from '../../controls/Rows.jsx';
import { TextPage } from '../../controls/TextPage.jsx';
import { ctx, rev } from '../../context.js';
import { newReservationId } from '../../live/connection.js';
import { recallMarks, refusal, write } from '../../actions/seating.js';
import { busy, moving, notice, panel, section, wide } from '../../view.js';
import { ArrangePanel } from '../plan/ArrangePanel.jsx';
import { WhoMoves } from '../plan/WhoMoves.jsx';
import { BookingPanel } from './BookingPanel.jsx';
import { BookingRow } from './BookingRow.jsx';
import { listStates } from './listStates.js';
import { ExamplePage } from './ExamplePage.jsx';

const ORDERS = [
  ['ora', 'Orario'],
  ['nome', 'Nome'],
  ['persone', 'Persone'],
  ['sala', 'Sala'],
  ['come', 'Come inserite'],
];
/** The order of the list, kept while the app is open. */
const order = signal('ora');

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** The panel values of this section. Anything open over a booking keeps it under. */
const KINDS = ['booking', 'sort', 'more', 'paste', 'copy', 'example', 'arrange'];
const bookingOf = (open) => (open?.kind === 'booking' ? open : (open?.under ?? null));
const shut = () => (panel.value = bookingOf(panel.peek()));
/** The pages over the whole section: they leave the bar in sight. */
const PAGES = ['paste', 'copy', 'example'];
/** The page left open with the section, what was written in it, and the evening it was about. */
let left = null;
const MENUS = ['sort', 'more'];
const over = (kind) =>
  (panel.value = {
    kind,
    under: bookingOf(panel.peek()),
    close: shut,
    page: PAGES.includes(kind),
    menu: MENUS.includes(kind),
  });

function closeBooking() {
  // Saves the field being written.
  document.activeElement?.blur?.();
  panel.value = null;
}
const openBooking = (id, select) => (panel.value = { kind: 'booking', id, select, focus: {}, close: closeBooking });

const askReplace = async (title, action) =>
  !ctx.S.res.length ||
  ask({ title, text: `L’elenco di ora, ${count(ctx.S.res.length, 'gruppo', 'gruppi')}, viene sostituito.`, action });

async function fromPlan() {
  if (await askReplace('Ricavare l’elenco dai tavoli?', 'Sostituisci')) listFromPlan();
}

function badTimeError([{ row, time }, ...more]) {
  const shown = time.length > 20 ? `${time.slice(0, 20)}…` : time;
  const others = more.length === 1 ? ' (e un’altra riga)' : more.length ? ` (e altre ${more.length} righe)` : '';
  return `Riga ${row}: orario «${shown}» non valido${others}.`;
}

async function load(text) {
  const { list, bad } = parseReservations(text, newReservationId);
  if (bad.length) return badTimeError(bad);
  if (!list.length) {
    return 'Nessuna prenotazione nel testo. Una riga per gruppo: nome; ora; persone; durata; sala; forma; capotavola; tavoli';
  }
  if (!(await askReplace('Sostituire le prenotazioni?', 'Sostituisci'))) return undefined;
  replace(list);
  shut();
  return undefined;
}

async function generate(gen) {
  if (!(await askReplace('Generare un esempio?', 'Sostituisci'))) return;
  example(gen);
  shut();
}

const paste = () => over('paste');

function Title({ res, lost }) {
  const people = res.reduce((sum, r) => sum + (+r.p || 0), 0);
  return (
    <div class="bookings-title">
      <h1>Prenotazioni</h1>
      <p>
        {count(res.length, 'gruppo', 'gruppi')}, {count(people, 'persona', 'persone')}
        {lost > 0 && (
          <>
            , <b>{lost} senza tavolo</b>
          </>
        )}
      </p>
    </div>
  );
}

/** The two buttons at the top, and the menu of the one that was touched. */
function Tools({ open, items }) {
  const glass = useGlass();
  const button = (kind, icon, label) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-haspopup="menu"
      aria-expanded={String(open === kind)}
      onClick={() => (open === kind ? shut() : over(kind))}
    >
      <Icon name={icon} />
    </button>
  );
  return (
    <div class="menu-anchor">
      <div class="glass bookings-caps" ref={glass}>
        {button('sort', 'arrow-up-down', 'Ordina')}
        {button('more', 'ellipsis', 'Altre azioni')}
      </div>
      {items && <Menu label={open === 'sort' ? 'Ordina' : 'Altre azioni'} items={items} onClose={shut} />}
    </div>
  );
}

/** The result of arranging is seen on the plan, but nobody is taken away from a page being written. */
function toPlan() {
  if (panel.peek()?.page) return;
  panel.value = null;
  section.value = 'plan';
}

function Actions({ onAdd, empty, under }) {
  const glass = useGlass();
  const box = useRef(null);
  // How high the two buttons are: the list of a phone ends over them.
  useLayoutEffect(() => {
    const actions = box.current;
    const note = () => actions.parentElement.style.setProperty('--actions', `${actions.offsetHeight}px`);
    note();
    const observer = new ResizeObserver(note);
    observer.observe(actions);
    return () => observer.disconnect();
  }, []);
  return (
    <div class="bookings-actions" ref={box}>
      <button type="button" class="glass bookings-add" ref={glass} disabled={!!busy.value} onClick={onAdd}>
        <Icon name="plus" />
        Aggiungi
      </button>
      <ArrangeButton disabled={empty} onArranged={toPlan} options={{ under, close: shut }} />
    </div>
  );
}

function Empty({ onAdd }) {
  return (
    <div class="empty bookings-empty">
      <p class="empty-title">Nessuna prenotazione</p>
      <button type="button" onClick={onAdd}>
        <Icon name="plus" />
        Aggiungi una prenotazione
      </button>
      <button type="button" onClick={paste}>
        <Icon name="clipboard-paste" />
        Incolla prenotazioni
      </button>
      <button type="button" disabled={!ctx.S.tables.length} onClick={fromPlan}>
        <Icon name="scan" />
        Elenco dai tavoli in pianta
      </button>
    </div>
  );
}

function Totals({ res }) {
  return (
    <Panel title="Arrivi" docked>
      <div class="panel-content">
        <ul class="card bookings-totals">
          {groupByTime(res).map(({ time, people }) => (
            <li key={time}>
              <Row text={time} value={count(people, 'persona', 'persone')} />
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}

export function BookingsSection() {
  // Redraw when ctx changes.
  void rev.value;
  const { res, tables, gen } = ctx.S;
  const tablet = wide.value;
  const open = panel.value;
  const chosen = bookingOf(open);
  // Kept while who changes table is shown over the booking.
  const visit = useMemo(() => ({}), [chosen?.id]);
  const touched = chosen ? res.find((r) => r.id === chosen.id) : null;
  const states = listStates();
  const lost = [...states.values()].filter((s) => s.state === 'lost').length;

  const root = useRef(null);
  const list = useRef(null);
  const rows = useRef(new Map());
  // What the sheet of a phone takes from the bottom of the list.
  const [covered, setCovered] = useState(0);
  const [message, setMessage] = useState('');
  // The new reservation the list has still to scroll to.
  const added = useRef(null);

  // After a reload, the tables that no longer served are asked about again.
  useEffect(() => {
    recallMarks().catch((error) => console.warn(error));
  }, []);
  // Leaving the section closes what it opened, but a page is found again as it
  // was, as those of Altro.
  useLayoutEffect(() => {
    if (left && left.name === ctx.S.name) panel.value = left.open;
    left = null;
    return () => {
      const open = panel.peek();
      if (open?.page) left = { name: ctx.S.name, open: { ...open, under: null } };
      if (KINDS.includes(open?.kind)) panel.value = null;
      moving.value = null;
    };
  }, []);
  // A calculation still waiting is done before the page or the section is left.
  useEffect(() => {
    const hidden = () => document.visibilityState === 'hidden' && flushCount();
    addEventListener('pagehide', flushCount);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      removeEventListener('pagehide', flushCount);
      document.removeEventListener('visibilitychange', hidden);
      flushCount();
    };
  }, []);
  // How many rows a column of the tablet shows.
  const [fits, setFits] = useState(0);
  const measure = () => {
    const column = list.current.querySelector('.bookings-column');
    const row = column?.querySelector('.booking-row');
    if (!wide.peek() || !row) return;
    const under = parseFloat(getComputedStyle(column).paddingBottom) || 0;
    setFits((list.current.clientHeight - under) / row.offsetHeight);
  };
  useLayoutEffect(measure);
  useEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(list.current);
    return () => observer.disconnect();
  }, []);
  // Another device may delete the touched reservation.
  const gone = !!chosen && !touched;
  useEffect(() => {
    // A page open over it stays, with what was written in it.
    if (gone) panel.value = open.kind === 'booking' ? null : { ...open, under: null };
  }, [gone]);
  // Where the focus goes once a group is removed: its row is no longer there.
  const after = useRef(null);
  useEffect(() => {
    if (!after.current) return;
    const { id } = after.current;
    after.current = null;
    (rows.current.get(id) ?? root.current.querySelector('.bookings-add')).focus();
  });
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(''), 4000);
    return () => clearTimeout(timer);
  }, [message]);
  useLayoutEffect(() => {
    const row = rows.current.get(added.current);
    if (!row || (!tablet && !covered)) return;
    added.current = null;
    const box = list.current;
    // Below the top of the list, so the time above it shows too, if the sheet
    // leaves room for both.
    const above = Math.max(0, Math.min(60, box.clientHeight - covered - row.offsetHeight));
    box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - above;
  });

  useLayoutEffect(() => {
    const row = tablet && touched && rows.current.get(touched.id);
    if (!row) return;
    // Only up, for a row the bar covers: any other opens where it is.
    const margin = parseFloat(getComputedStyle(row).scrollMarginBottom) || 0;
    const over = row.getBoundingClientRect().bottom - (list.current.getBoundingClientRect().bottom - margin);
    if (over > 0) list.current.scrollTop += over;
  }, [touched?.id, tablet]);

  const onAdd = () => {
    const id = add();
    if (id === null) return;
    added.current = id;
    openBooking(id, {});
  };
  const onRemove = (id) => {
    const all = [...list.current.querySelectorAll('.booking-row')];
    const at = all.indexOf(rows.current.get(id));
    const next = all[at + 1] ?? all[at - 1];
    after.current = { id: [...rows.current].find(([, element]) => element === next)?.[0] };
    remove(id);
    panel.value = null;
  };
  const copy = async () => {
    const text = formatReservations(ctx.S.res);
    try {
      await navigator.clipboard.writeText(text);
      setMessage('Prenotazioni copiate');
    } catch {
      over('copy');
    }
  };

  const menus = {
    sort: ORDERS.map(([key, text]) => ({ text, checked: order.value === key, onClick: () => (order.value = key) })),
    more: [
      { text: 'Elenco dai tavoli in pianta', icon: 'scan', disabled: !tables.length, onClick: fromPlan },
      { text: 'Incolla prenotazioni', icon: 'clipboard-paste', onClick: paste },
      { text: 'Copia come testo', icon: 'copy', onClick: copy },
      { text: 'Genera un esempio', icon: 'shuffle', onClick: () => over('example') },
    ],
  };

  const rowsOf = (items) => (
    <ul class="bookings-card">
      {items.map((r) => (
        <BookingRow
          key={r.id}
          booking={r}
          state={states.get(r)}
          selected={r === touched}
          onOpen={() => openBooking(r.id)}
          rowRef={(element) => (element ? rows.current.set(r.id, element) : rows.current.delete(r.id))}
        />
      ))}
    </ul>
  );
  const timesOf = (groups) =>
    groups.map(({ time, list: items, people, total = items.length, continued }) => {
      const heading = continued ? `${time}, segue` : time;
      return (
        <section key={time} aria-label={heading}>
          <header class="bookings-time">
            <h2>{heading}</h2>
            {!continued && (
              <span>
                {count(total, 'gruppo', 'gruppi')}, {count(people, 'persona', 'persone')}
              </span>
            )}
          </header>
          {rowsOf(items)}
        </section>
      );
    });

  let content;
  if (!res.length) content = <Empty onAdd={onAdd} />;
  else if (order.value === 'ora') {
    const groups = groupByTime(res);
    content = tablet ? (
      columnsOf(groups, fits).map((column, i) => (
        <div class="bookings-column" key={i}>
          {timesOf(column)}
        </div>
      ))
    ) : (
      <div class="bookings-column">{timesOf(groups)}</div>
    );
  } else {
    const all = sorted(order.value);
    const half = tablet ? Math.ceil(all.length / 2) : all.length;
    content = [all.slice(0, half), all.slice(half)].map(
      (column, i) =>
        column.length > 0 && (
          <div class="bookings-column plain" key={i}>
            {rowsOf(column)}
          </div>
        ),
    );
  }

  const actions = <Actions onAdd={onAdd} empty={!res.length} under={chosen} />;
  // The options of arranging take the place of the panel of a group.
  const arranging = open?.kind === 'arrange';
  const change = moving.value;
  const confirmMoves = () => {
    moving.value = null;
    const why = refusal(change);
    if (!why) return write(change.proposal.tables, change.visit);
    // The booking is opened again, and asks again.
    notice.value = why;
    openBooking(change.id);
  };
  return (
    <div class="bookings" ref={root}>
      <div class="bookings-main">
        <header class="bookings-head">
          <Title res={res} lost={lost} />
          <Tools open={open?.kind} items={menus[open?.kind]} />
          {tablet && actions}
        </header>
        <div
          class="bookings-list"
          ref={list}
          style={covered && !tablet ? { paddingBottom: covered + 'px' } : undefined}
        >
          {content}
        </div>
      </div>
      {!tablet && actions}
      <p class="bookings-message" role="status">
        {message && <span>{message}</span>}
      </p>
      {tablet && !touched && !arranging && !change && res.length > 0 && <Totals res={res} />}
      {arranging && <ArrangePanel />}
      {change && (
        <WhoMoves proposal={change.proposal} onConfirm={confirmMoves} onCancel={() => (moving.value = null)} />
      )}
      {touched && !arranging && !change && (
        <BookingPanel
          booking={touched}
          visit={visit}
          state={states.get(touched)}
          open={chosen}
          row={() => rows.current.get(touched.id)}
          onClose={closeBooking}
          onRemove={onRemove}
          onCover={tablet ? undefined : setCovered}
        />
      )}
      {open?.kind === 'paste' && (
        <TextPage
          title="Incolla prenotazioni"
          text={open.text ?? ''}
          onWrite={(text) => (open.text = text)}
          onLoad={load}
          onClose={shut}
          busy={!!busy.value}
        />
      )}
      {open?.kind === 'copy' && (
        <TextPage
          title="Copia come testo"
          text={open.text ?? formatReservations(res)}
          onWrite={(text) => (open.text = text)}
          onClose={shut}
        />
      )}
      {open?.kind === 'example' && (
        <ExamplePage
          initial={open.gen ?? gen}
          onWrite={(written) => (open.gen = written)}
          onGenerate={generate}
          busy={!!busy.value}
          onClose={shut}
        />
      )}
    </div>
  );
}
