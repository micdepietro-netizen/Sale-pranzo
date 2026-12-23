// Saving an evening from the page: what the list and Altro share.
import { signal } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import { shortDateTime } from '../../../core/format.js';
import { list, save } from '../../actions/evenings.js';
import { ask } from '../../controls/Confirm.jsx';
import { ctx, rev } from '../../context.js';
import { live } from '../../live/state.js';

/** What the server answered to the last request, '' when it went well. */
export const problem = signal('');

/** Runs a request and shows its error. False when it failed. */
export async function attempt(work) {
  problem.value = '';
  try {
    await work();
    return true;
  } catch (e) {
    problem.value = e.message;
    return false;
  }
}

/** The name of the evening that is open, '' when none of the list is. */
export const openName = () => (live.api ? (live.session?.name ?? '') : ctx.S.name);

export function useEvenings() {
  const [evenings, setEvenings] = useState([]);
  const version = rev.value;
  useEffect(() => {
    list().then(setEvenings);
  }, [version]);
  return evenings;
}

/** "oggi alle 20:02", "il 22/12 alle 18:40"; short leaves "oggi" out. */
export function when(ms, short = false) {
  const [day, time] = shortDateTime(ms).split(' ');
  const today = new Date(ms).toDateString() === new Date().toDateString();
  if (!today) return `il ${day} alle ${time}`;
  return short ? `alle ${time}` : `oggi alle ${time}`;
}

/** False when nothing was saved: no name, or another evening to keep. */
export async function saveAs(typed) {
  const name = typed.trim();
  if (!name) return false;
  if (name !== openName() && (await list()).some((e) => e.name === name)) {
    const yes = await ask(
      live.api
        ? {
            title: `Esiste già la serata «${name}» sul server.`,
            text: 'Sostituirla per tutti con questa pianta?',
            action: 'Sostituisci',
          }
        : {
            title: `Sostituire «${name}»?`,
            text: 'Esiste già una serata con questo nome: al suo posto viene salvata questa pianta.',
            action: 'Sostituisci',
          },
    );
    if (!yes) return false;
  }
  return attempt(() => save(name));
}
