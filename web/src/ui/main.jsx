// Start of the page: load the saved state and show the app.
import { effect } from '@preact/signals';
import { render } from 'preact';
import { fingerprint } from '../state/evenings.js';
import { restore, savedSection } from '../state/restore.js';
import { firstArrange } from './actions/layout.js';
import { select } from './actions/tables.js';
import { App } from './App.jsx';
import { goOnWhenSent } from './live/atstart.js';
import { localChanged, sendPresence, sharedName, startServer } from './live/connection.js';
import { ctx, forget, rebuildFloor, refresh, rev } from './context.js';
import { watchClock } from './moment.js';
import { thePlanner } from './planning.js';
import { watchScreen } from './screen.js';
import { currentSnapshot, load, save } from './storage.js';
import { back, busy, panel, section } from './view.js';

/** The card of the marked table is shown when open and Pianta is. */
function followSelection() {
  // Read, so that a change of what is touched runs this again.
  void rev.value;
  // Gone with its table, however that went.
  if (!ctx.S.tables[ctx.sel]) ctx.card = false;
  const open = section.value === 'plan' && ctx.card;
  const shown = panel.peek()?.kind === 'table';
  if (open && !shown) panel.value = { kind: 'table', close: () => select(-1) };
  else if (!open && shown) panel.value = null;
}

/** The others are told which table is touched here. */
let touched = '';
function tellOthers() {
  void rev.value;
  const id = ctx.S.tables[ctx.sel]?.id || '';
  if (id === touched) return;
  touched = id;
  sendPresence();
}

/** All that a saved evening keeps, but the tables. */
const rest = () => fingerprint({ ...ctx.S, tables: [] });

/**
 * First opening: the sample groups take their places. It stays a first opening
 * until that has ended, as the page may be closed before, unless the person has
 * changed or saved something meanwhile.
 */
function firstArrangement(first) {
  if (first) ctx.S.unarranged = rest();
  const atStart = ctx.S.unarranged;
  if (atStart === undefined) return;
  if (ctx.S.tables.length || rest() !== atStart || Object.keys(ctx.S.scen).length) {
    delete ctx.S.unarranged;
    save();
    return;
  }
  save();
  firstArrange().then((done) => {
    // Where the person starts from: nothing for "Annulla" to take back.
    if (done) forget();
    delete ctx.S.unarranged;
    // Remembered, so that leaving it untouched loses nothing. Not when something
    // arrived meanwhile: it would count as untouched.
    if (rest() === atStart) ctx.S.fresh = fingerprint(ctx.S);
    save();
  });
}

function start(data) {
  const saved = data && data.tables ? data : load();
  ctx.S = restore(saved);
  // v3.0.1 did not save the name: without it the evening it shared would be left.
  if (saved && !saved.name) ctx.S.name = sharedName() ?? ctx.S.name;
  rebuildFloor();
  section.value = savedSection(saved);
  refresh();
  // Saves again when the section changes.
  effect(save);
  effect(followSelection);
  effect(tellOthers);
  effect(() => {
    document.documentElement.toggleAttribute('data-busy', !!busy.value);
  });
  watchScreen();
  watchClock();
  thePlanner();
  render(<App />, document.getElementById('app'));
  firstArrangement(!saved);
  window.claude?.hot?.snapshot?.(currentSnapshot);
  ctx.changed = localChanged;
  startServer();
  goOnWhenSent();
}

// The outline of the plan is only for the keys: a WebView counts a touch too.
for (const [type, keys] of [
  ['keydown', true],
  ['pointerdown', false],
])
  addEventListener(type, () => document.documentElement.toggleAttribute('data-keys', keys), true);

window.appBack = back;
const hot = window.claude?.hot;
if (hot?.ready) hot.ready(start);
else start(hot?.data ?? {});
