// What is on screen. Nothing here is saved, except the section.
import { computed, signal } from '@preact/signals';

export const section = signal('plan');
/**
 * null, {kind:'table'}, {kind:'arrange'}, {kind:'checks'} or {kind:'booking', id}.
 * close(), if there, is how it is closed; a new focus moves the focus to it.
 */
export const panel = signal(null);
/** Tablet view. */
export const wide = signal(false);
/** A phone sheet covers the bottom of the screen. */
export const sheet = computed(() => !wide.value && panel.value !== null);
/** A tablet held upright: the app only asks to turn it. */
export const upright = signal(false);
export const road = signal(false);
/** Room shown on a phone: its index in ROOMS, or 'all'. */
export const room = signal(2);
/** The view of the plan after a pan or a zoom; null shows the chosen room. */
export const camera = signal(null);
/** null, 'add' or 'zone'. */
export const mode = signal(null);
/** null, or {progress: number|null} while a long calculation runs. */
export const busy = signal(null);
export const notice = signal('');
/** Page open in Altro: null, 'evenings', 'spaces', 'shared', 'layout' or 'updates'. */
export const page = signal(null);

/** View of Serata: 'plan', 'tables' or 'summary'. A tablet shows the plan always. */
export const eveningView = signal('plan');
/** The view of Serata's plan after a pan or a zoom. */
export const eveningCamera = signal(null);
/** The table every 30 minutes is open in Serata. */
export const halfHoursOpen = signal(false);

/** One step back; false when there is nowhere to go, so the Android app can close. */
export function back() {
  const open = panel.peek();
  // A question is over everything: closing it answers no.
  const question = globalThis.document?.querySelector('dialog[open]');
  if (question) question.close();
  else if (halfHoursOpen.peek() && section.peek() === 'evening') halfHoursOpen.value = false;
  else if (open?.close) open.close();
  else if (open) panel.value = null;
  // A tablet shows Spazi minimi beside the list even with no page chosen.
  else if (section.peek() === 'more' && page.peek() && !(wide.peek() && page.peek() === 'spaces')) page.value = null;
  else if (section.peek() !== 'plan') section.value = 'plan';
  else return false;
  return true;
}
