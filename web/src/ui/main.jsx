// Start of the page: load the saved state and show the app.
import { effect } from '@preact/signals';
import { render } from 'preact';
import { restore, sectionOf } from '../state/restore.js';
import { App } from './App.jsx';
import { ctx, rebuildFloor, refresh } from './context.js';
import { watchScreen } from './screen.js';
import { currentSnapshot, load, save } from './storage.js';
import { back, busy, section } from './view.js';

function start(data) {
  const saved = data && data.tables ? data : load();
  ctx.S = restore(saved);
  rebuildFloor();
  section.value = sectionOf(saved?.tab);
  refresh();
  // Saves again when the section changes.
  effect(save);
  effect(() => {
    document.documentElement.toggleAttribute('data-busy', !!busy.value);
  });
  watchScreen();
  render(<App />, document.getElementById('app'));
  window.claude?.hot?.snapshot?.(currentSnapshot);
}

window.appBack = back;
const hot = window.claude?.hot;
if (hot?.ready) hot.ready(start);
else start(hot?.data ?? {});
