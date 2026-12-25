// What is on screen. Nothing here is saved, except the section, which is only
// written for older versions: the app opens on Live every time.
import { computed, signal } from '@preact/signals';
import { START } from './plan/home.js';

/** How the update of the app is going: stays until it says something else. */
export const progress = signal('');

export const section = signal('live');
/**
 * null, {kind:'table'}, {kind:'arrange'}, {kind:'checks'} or {kind:'booking', id}.
 * close(), if there, is how it is closed; a new focus moves the focus to it;
 * page is true for a page over the whole section, menu for a menu.
 */
export const panel = signal(null);
/** The change that moves others, while it waits to be confirmed over its booking: {id, proposal, sig}. */
export const moving = signal(null);
/** The chart of the time is open in Pianta. */
export const timeOpen = signal(false);
// The options and the list of a section do not stay on for the next one.
section.subscribe(() => {
  timeOpen.value = false;
  if (['arrange', 'checks', 'live'].includes(panel.peek()?.kind)) panel.value = null;
});
/** Tablet view. */
export const wide = signal(false);
/** A tablet too short or too narrow for the legend and the chart in full. */
export const compact = signal(false);
/** A tablet with a narrower panel on the right. */
export const narrow = signal(false);
/** A phone sheet covers the bottom of the screen. A page leaves the bar in sight. */
export const sheet = computed(() => !wide.value && panel.value !== null && !panel.value.page);
/** A tablet held upright: the app only asks to turn it. */
export const upright = signal(false);
export const road = signal(false);
/** Room shown on a phone: its index in ROOMS, or 'all'. */
export const room = signal(2);
/** The view of the plan: see plan/home.js. */
export const camera = signal(START);
/** null, 'add' or 'zone'. */
export const mode = signal(null);
/**
 * null, or {progress: number|null} while a long calculation runs; {text, giveUp}
 * too while something else is waited for, which giveUp() abandons.
 */
export const busy = signal(null);
export const notice = signal('');
/** Changes left in the Android app's copy are being sent: see live/atstart.js. */
export const sending = signal(false);
/** What stays said until closed: see live/words.js. */
export const lasting = signal([]);
/** Page open in Altro: null, 'evenings', 'spaces', 'shared' or 'layout'. */
export const page = signal(null);

/** View of Live on a phone: 'plan' or 'list'. */
export const liveView = signal('plan');
/** Room shown on the plan of Live, which leaves Pianta as it was. */
export const liveRoom = signal(2);
/**
 * The view of the plan of Live: moved is the one the person left, null for the
 * room; lifted brings a touched table out from under its sheet. glide: the app
 * moved it last.
 */
export const liveCamera = signal({ moved: null, lifted: null, glide: true });

/** View of Serata: 'plan', 'tables', 'summary' or 'moves'. A tablet shows the plan always. */
export const eveningView = signal('plan');
/** The move shown on Serata's plan, by its key (see movesData.js), or null. */
export const shownMove = signal(null);
/** The view of the plan around that move, after a pan or a zoom. */
export const moveCamera = signal(null);
// Leaving Serata closes the move shown: it comes back on the list.
section.subscribe((name) => {
  if (name === 'evening' || !shownMove.peek()) return;
  shownMove.value = null;
  eveningView.value = 'moves';
});
/** The view of Serata's plan after a pan or a zoom. */
export const eveningCamera = signal(null);
/** The table every 30 minutes is open in Serata. */
export const halfHoursOpen = signal(false);

/** One step back; false when there is nowhere to go, so the Android app can close. */
export function back() {
  // A question on top is answered first, as "Annulla"; then a popup, as its X.
  const doc = globalThis.document;
  const question = doc?.querySelector('dialog.confirm[open]') ?? doc?.querySelector('dialog.seats[open]');
  if (question) {
    question.close();
    return true;
  }
  // On a tablet the options of Pianta are part of the right panel.
  const docked = panel.peek()?.kind === 'arrange' && wide.peek() && section.peek() === 'plan';
  const open = docked ? null : panel.peek();
  if (moving.peek()) moving.value = null;
  else if (halfHoursOpen.peek() && section.peek() === 'evening') halfHoursOpen.value = false;
  else if (timeOpen.peek()) timeOpen.value = false;
  else if (shownMove.peek() && section.peek() === 'evening') {
    shownMove.value = null;
    if (!wide.peek()) eveningView.value = 'moves';
  } else if (open?.close) open.close();
  else if (open) panel.value = null;
  // A tablet shows Spazi minimi beside the list even with no page chosen.
  else if (section.peek() === 'more' && page.peek() && !(wide.peek() && page.peek() === 'spaces')) page.value = null;
  else if (section.peek() !== 'live') section.value = 'live';
  else return false;
  return true;
}
