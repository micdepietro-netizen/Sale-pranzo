// What is on screen. Nothing here is saved, except the section.
import { signal } from '@preact/signals';

export const section = signal('plan');
/** null, {kind:'table'}, {kind:'arrange'}, {kind:'checks'} or {kind:'booking', id}. */
export const panel = signal(null);
/** Tablet view. */
export const wide = signal(false);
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

/** One step back; false when there is nowhere to go, so the Android app can close. */
export function back() {
  if (panel.peek()) panel.value = null;
  else if (section.peek() !== 'plan') section.value = 'plan';
  else return false;
  return true;
}
