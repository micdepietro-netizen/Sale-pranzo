// Printing the layout: the plan, then the table of the tables.
import { render } from 'preact';
import { ROOMS } from '../../plan/rooms.js';
import { shape } from '../../tables/shape.js';
import { ctx, resById } from '../context.js';
import { Plan } from '../plan/Plan.jsx';
import { busy, notice } from '../view.js';

const SHAPE_NAMES = { I: 'in linea', L: 'a L', U: 'a U' };
const COLUMNS = ['Tavolo', 'Sala', 'Forma', 'Posti', 'Prenotazione', 'Persone', 'Ora', 'Avviso'];

const today = () => new Date().toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });

function Head({ name }) {
  const { S, A } = ctx;
  const seats = (list) => list.reduce((sum, g) => sum + g.n, 0);
  const rooms = ROOMS.map((room, k) => {
    const here = A.g.filter((g) => g.r === k);
    return `${room.name}: ${here.length} tavoli, ${seats(here)} posti`;
  });
  const booked = S.res.reduce((sum, r) => sum + (+r.p || 0), 0);
  return (
    <>
      <h1>{['Disposizione', name].filter(Boolean).join(' ')}</h1>
      <p>
        {[`${S.tables.length} tavoli`, `${seats(A.g)} posti`, `${booked} persone prenotate`, ...rooms].join(' · ')}
        {' · stampata il ' + today()}
      </p>
    </>
  );
}

function Rows() {
  const { S, A } = ctx;
  const g = A.g;
  const order = S.tables.map((_, i) => i).sort((a, b) => g[a].r - g[b].r || +g[a].id.slice(1) - +g[b].id.slice(1));
  return order.map((i) => {
    const t = S.tables[i];
    const res = t.p != null && resById(t.p);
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
  const { S, A } = ctx;
  return (
    <>
      <div class="first">
        <Head name={name} />
        <Plan print={S.p} tables={S.tables} geometry={A.g} resById={resById} zones={S.zones} doorsOpen={S.p.doors} />
      </div>
      <div>
        <Head name={name} />
        <table>
          <thead>
            <tr>
              {COLUMNS.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <Rows />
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

/** What the looks of the view are made of, copied into the saved file. */
const LOOKS = [
  'font-family',
  'font-size',
  'font-weight',
  'font-feature-settings',
  'letter-spacing',
  'word-spacing',
  'line-height',
  'color',
  'text-align',
  'margin',
  'padding',
  'border-bottom',
  'border-collapse',
  'width',
  'height',
  'break-after',
  'fill',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
  'paint-order',
  'text-anchor',
  'transform',
  'print-color-adjust',
];

/**
 * The view as a page that needs nothing else: every look is written on its
 * element, with the page's variables already resolved, and the font goes along.
 */
function ownFile(title) {
  const copy = view().cloneNode(true);
  const copies = [copy, ...copy.querySelectorAll('*')];
  [view(), ...view().querySelectorAll('*')].forEach((element, i) => {
    const style = getComputedStyle(element);
    // A "none" here would undo the transform written as an attribute.
    const looks = LOOKS.map((name) => [name, style.getPropertyValue(name)])
      .filter(([name, value]) => name !== 'transform' || value !== 'none')
      .map(([name, value]) => `${name}:${value}`);
    copies[i].setAttribute('style', looks.join(';'));
  });
  const fonts = [...document.styleSheets]
    .flatMap((sheet) => [...sheet.cssRules])
    .filter((rule) => rule instanceof CSSFontFaceRule)
    .map((rule) => rule.cssText);
  const doc = document.implementation.createHTMLDocument(title);
  doc.documentElement.lang = 'it';
  doc.head.prepend(
    Object.assign(doc.createElement('meta'), { httpEquiv: 'content-type', content: 'text/html; charset=utf-8' }),
  );
  const css = `${fonts.join('')}@page{size:A4 landscape;margin:10mm}body{margin:0}`;
  doc.head.append(Object.assign(doc.createElement('style'), { textContent: css }));
  // In two pieces: this code sits inside a script tag of the page.
  const print = "<script>addEventListener('load',()=>setTimeout(()=>print(),300))<" + '/script>';
  return `<!DOCTYPE html><html lang="it">${doc.head.outerHTML}<body>${copy.innerHTML}${print}</body></html>`;
}

async function save(downloads, title) {
  const data = ownFile(title);
  empty();
  try {
    await downloads.save({ filename: title.replace(/[\\/:*?"<>|]/g, '-') + '.html', data });
    notice.value = 'File salvato: aprilo nel browser, si apre la stampa (puoi anche salvare in PDF).';
  } catch (e) {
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
  const name = ctx.S.name.trim();
  const title = ['Disposizione', name].filter(Boolean).join(' ');
  empty();
  render(<PrintPage name={name} />, view());
  notice.value = '';
  if (android?.print) {
    // The app draws the page after this returns, and says nothing when done.
    android.print(title);
    emptyOn(TOUCHES);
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
