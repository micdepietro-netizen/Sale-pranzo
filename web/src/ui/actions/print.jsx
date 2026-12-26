// Printing the layout: the plan, then the table of the tables.
import { render } from 'preact';
import { analyze } from '../../checks/analyze.js';
import { hhmm } from '../../core/format.js';
import { renamed } from '../../evening/check.js';
import { ROOMS } from '../../plan/rooms.js';
import { shape } from '../../tables/shape.js';
import { ctx, env, resById } from '../context.js';
import { shownMinute } from '../moment.js';
import { drawnOnPaper, lateTables } from '../plan/atMinute.js';
import { problems, tableProblems } from '../plan/labels.js';
import { Plan } from '../plan/Plan.jsx';
import { busy, notice } from '../view.js';

const SHAPE_NAMES = { I: 'in linea', L: 'a L', U: 'a U' };
const COLUMNS = ['Tavolo', 'Sala', 'Forma', 'Posti', 'Prenotazione', 'Persone', 'Ora', 'Avviso'];

const today = () => new Date().toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const tablesAndSeats = (list) => {
  const seats = list.reduce((sum, g) => sum + g.n, 0);
  return [count(list.length, 'tavolo', 'tavoli'), count(seats, 'posto', 'posti')];
};

/**
 * What goes on paper: every table, or for an evening with times those standing
 * at the minute shown, judged among themselves, with that time. who: the group
 * the sheet names on each.
 */
function paperNow() {
  const { S, A } = ctx;
  const drawn = drawnOnPaper();
  if (!drawn) return { tables: S.tables, A, time: null, who: S.tables.map((t) => t.p) };
  const { indexes, who } = drawn;
  const tables = indexes.map((i) => S.tables[i]);
  const names = indexes.map((i) => A.g[i].id);
  const found = analyze(tables, env());
  const g = found.g.map((x, k) => ({ ...x, id: names[k] }));
  const V = found.V.map((v) => v.map((line) => renamed(line, found.g, names)));
  const live = indexes.map((i) => drawn.live[i]);
  return { tables, A: { g, V, msgs: found.msgs }, time: hhmm(shownMinute()), live, who };
}

function Head({ name, paper }) {
  const { S } = ctx;
  const { A, time } = paper;
  const rooms = ROOMS.map((room, k) => `${room.name}: ${tablesAndSeats(A.g.filter((g) => g.r === k)).join(', ')}`);
  const booked = S.res.reduce((sum, r) => sum + (+r.p || 0), 0);
  return (
    <>
      <h1>{['Disposizione', name, time && 'alle ' + time].filter(Boolean).join(' ')}</h1>
      <p>
        {[...tablesAndSeats(A.g), count(booked, 'persona prenotata', 'persone prenotate'), ...rooms].join(' · ')}
        {' · stampata il ' + today()}
      </p>
    </>
  );
}

function Rows({ paper: { tables, A, who } }) {
  const g = A.g;
  const order = tables.map((_, i) => i).sort((a, b) => g[a].r - g[b].r || +g[a].id.slice(1) - +g[b].id.slice(1));
  return order.map((i) => {
    const t = tables[i];
    const res = who[i] != null && resById(who[i]);
    const modules = shape(t).n;
    return (
      <tr key={i}>
        <td>{g[i].id}</td>
        <td>{ROOMS[g[i].r]?.name}</td>
        <td>
          {SHAPE_NAMES[t.sh || 'I']} · {modules} {modules > 1 ? 'moduli' : 'modulo'}
        </td>
        <td>{g[i].n}</td>
        <td>{res && res.n}</td>
        <td>{res && res.p}</td>
        <td>{res && res.t}</td>
        <td>{A.V[i][0]}</td>
      </tr>
    );
  });
}

/** The whole print view. Nothing of what is touched on screen goes in. */
function PrintPage({ name }) {
  const { S, unplaced, autoSplit } = ctx;
  const paper = paperNow();
  const { tables, A } = paper;
  // Black on white the red is not told apart: a late group has the "!" here too.
  const late = new Set(lateTables().map((s) => S.tables[s.i]));
  const marked = tableProblems(problems({ S: { ...S, tables }, A, unplaced, autoSplit }), tables.length).map(
    (wrong, k) => wrong || late.has(tables[k]),
  );
  return (
    <>
      <div class="first">
        <Head name={name} paper={paper} />
        <Plan
          print={S.p}
          tables={tables}
          geometry={A.g}
          live={paper.live}
          resById={resById}
          zones={S.zones}
          doorsOpen={S.p.doors}
          problems={marked}
        />
      </div>
      <div>
        <Head name={name} paper={paper} />
        <table>
          <thead>
            <tr>
              {COLUMNS.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <Rows paper={paper} />
          </tbody>
        </table>
      </div>
    </>
  );
}

const view = () => document.getElementById('printView');
const TOUCHES = ['pointerdown', 'keydown'];
let listening = null;

function empty() {
  listening?.abort();
  listening = null;
  render(null, view());
}

/** Empties the view at the first of these events on the window. */
function emptyOn(events) {
  listening = new AbortController();
  for (const type of events) addEventListener(type, empty, { capture: true, signal: listening.signal });
}

/**
 * The Android app opens the dialog of the system a little after print() returns,
 * and draws the page while it is open: the view stays until the page has been
 * hidden and shown again, or until the next print.
 */
function emptyWhenShownAgain() {
  listening = new AbortController();
  let hidden = false;
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.visibilityState === 'hidden') hidden = true;
      else if (hidden) empty();
    },
    { signal: listening.signal },
  );
}

function fill() {
  empty();
  const name = ctx.S.name.trim();
  render(<PrintPage name={name} />, view());
  return ['Disposizione', name].filter(Boolean).join(' ');
}

// The menu of the browser and Ctrl+P print without going through the button,
// which has already filled the view when it calls print().
addEventListener('beforeprint', () => {
  if (!ctx.S || view().childElementCount) return;
  fill();
  emptyOn(['afterprint', ...TOUCHES]);
});

/** What the looks of the view are made of, copied into the saved file. */
const LOOKS = [
  'display',
  'flex-direction',
  'flex-grow',
  'flex-shrink',
  'flex-basis',
  'min-height',
  'font-family',
  'font-size',
  'font-weight',
  'font-feature-settings',
  'letter-spacing',
  'word-spacing',
  'line-height',
  'overflow-wrap',
  'color',
  'text-align',
  'margin',
  'padding',
  'border-bottom',
  'border-collapse',
  'width',
  'height',
  'break-after',
  'break-inside',
  'opacity',
  'fill',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
  'paint-order',
  'text-anchor',
  'transform',
  'print-color-adjust',
];

/**
 * Writes the looks of every element of the view on its copy, with the page's
 * variables already resolved, as one class for all the elements that look alike.
 * @returns {string} the rules of those classes
 */
function writeLooks(copy) {
  const classes = new Map();
  const copies = copy.querySelectorAll('*');
  view()
    .querySelectorAll('*')
    .forEach((element, i) => {
      const style = getComputedStyle(element);
      // A "none" here would undo the transform written as an attribute.
      const looks = LOOKS.map((name) => [name, style.getPropertyValue(name)])
        .filter(([name, value]) => name !== 'transform' || value !== 'none')
        .map(([name, value]) => `${name}:${value}`)
        .join(';');
      if (!classes.has(looks)) classes.set(looks, 'x' + classes.size);
      copies[i].removeAttribute('style');
      copies[i].classList.add(classes.get(looks));
    });
  return [...classes].map(([looks, name]) => `.${name}{${looks}}`).join('');
}

/** A style sheet of another origin does not let its rules be read. */
function rulesOf(sheet) {
  try {
    return [...sheet.cssRules];
  } catch {
    return [];
  }
}

/** The view as a page that needs nothing else, with the font. */
function ownFile(title) {
  const copy = view().cloneNode(true);
  const looks = writeLooks(copy);
  const fonts = [...document.styleSheets]
    .flatMap(rulesOf)
    .filter((rule) => rule instanceof CSSFontFaceRule)
    .map((rule) => rule.cssText);
  const doc = document.implementation.createHTMLDocument(title);
  doc.documentElement.lang = 'it';
  doc.head.prepend(
    Object.assign(doc.createElement('meta'), { httpEquiv: 'content-type', content: 'text/html; charset=utf-8' }),
  );
  const css = `${fonts.join('')}@page{size:A4 landscape;margin:10mm}body{margin:0}${looks}`;
  doc.head.append(Object.assign(doc.createElement('style'), { textContent: css }));
  // In two pieces: this code sits inside a script tag of the page.
  const print = "<script>addEventListener('load',()=>setTimeout(()=>print(),300))<" + '/script>';
  return `<!DOCTYPE html><html lang="it">${doc.head.outerHTML}<body>${copy.innerHTML}${print}</body></html>`;
}

async function save(downloads, title) {
  try {
    const data = ownFile(title);
    empty();
    await downloads.save({ filename: title.replace(/[\\/:*?"<>|]/g, '-') + '.html', data });
    notice.value = 'File salvato: aprilo nel browser, si apre la stampa (puoi anche salvare in PDF).';
  } catch (e) {
    empty();
    notice.value =
      e?.code === 'declined'
        ? 'Salvataggio annullato.'
        : "Qui non posso salvare il file: usa l'app Android per stampare.";
  }
}

/** Prints with the Android app, with a file to open (inside Claude) or with the browser. */
export async function printLayout() {
  if (busy.peek()) return;
  const android = window.AndroidApp;
  const downloads =
    !android?.print && window.claude?.use ? await window.claude.use('downloads').catch(() => null) : null;
  const title = fill();
  notice.value = '';
  if (android?.print) {
    // The app draws the page after this returns, and says nothing when done.
    android.print(title);
    emptyWhenShownAgain();
  } else if (downloads) {
    await save(downloads, title);
  } else {
    emptyOn(['afterprint', ...TOUCHES]);
    try {
      window.print();
    } catch {
      // No printing here: the notice says what to do.
    }
    notice.value = "Se non si apre la finestra di stampa, usa l'app Android per stampare.";
  }
}
