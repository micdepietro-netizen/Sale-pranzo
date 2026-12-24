// Saving an evening from the page: what the list and Altro share.
import { signal } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import { shortDateTime } from '../../../core/format.js';
import { create, list, remove, save, saveCopy, setDate } from '../../actions/evenings.js';
import { isOpen, isUnsaved } from '../../../state/evenings.js';
import { ask } from '../../controls/Confirm.jsx';
import { ctx, rev } from '../../context.js';
import { live, sharing } from '../../live/state.js';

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

/** The card asked for: 'new', 'open' for the open evening, or null. */
export const card = signal(null);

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

const collapse = (name) => name.replace(/\s+/g, ' ').trim();

/** The evening that saving under the name writes over. Old versions kept double spaces. */
function sameAs(name, names) {
  if (names.includes(name)) return name;
  const { opened } = ctx.S;
  if (names.includes(opened) && collapse(opened) === name) return opened;
  return names.find((other) => collapse(other) === name);
}

/** Names on the server are kept as they are. */
async function saveOnServer(name, write) {
  // Asked of the server: the list on screen may be old, and saving replaces.
  let there = [];
  if (name !== openName() && !(await attempt(async () => (there = await live.api.list())))) return;
  if (there.some((e) => e.name === name)) {
    const yes = await ask({
      title: `Esiste già la serata «${name}» sul server.`,
      text: 'Sostituirla per tutti con questa pianta?',
      action: 'Sostituisci',
    });
    if (!yes) return;
  }
  if (await attempt(() => write(name))) return name;
}

/**
 * The name saved under; nothing when there is none, or another evening is kept.
 * write does the saving, once nothing is left to ask.
 */
export async function saveAs(typed, write = save) {
  const name = collapse(typed);
  if (!name) return;
  if (live.api) return saveOnServer(typed.trim(), write);
  const old = sameAs(
    name,
    (await list()).map((e) => e.name),
  );
  if (old !== undefined && old !== ctx.S.opened) {
    const yes = await ask({
      title: `Sostituire «${name}»?`,
      text: 'Esiste già una serata con questo nome: al suo posto viene salvata questa pianta.',
      action: 'Sostituisci',
    });
    if (!yes) return;
  }
  await write(name);
  if (old !== undefined && old !== name) await remove(old);
  return name;
}

/**
 * "Crea la serata". What is on screen and saved nowhere is asked about first, and
 * so is an evening of the same name. True when the new one is open.
 */
export async function createNew(typed, date) {
  const name = live.api ? typed.trim() : collapse(typed);
  if (
    !sharing() &&
    isUnsaved(ctx.S) &&
    !(await ask({
      title: 'Creare la nuova serata?',
      text: 'Hai modifiche non salvate. Creare lo stesso?',
      action: 'Crea',
    }))
  )
    return false;
  const replace = () =>
    ask({
      title: live.api ? `Esiste già la serata «${name}» sul server.` : `Sostituire «${name}»?`,
      text: live.api
        ? 'Sostituirla per tutti con una serata vuota?'
        : 'Esiste già una serata con questo nome: al suo posto viene salvata una serata vuota.',
      action: 'Sostituisci',
    });
  let keep = true;
  if ((await list()).some((e) => e.name === name)) {
    if (!(await replace())) return false;
    keep = false;
  }
  let made = false;
  if (!(await attempt(async () => (made = await create(name, date, keep))))) return false;
  // Made meanwhile by another device.
  if (!made && (await replace())) return attempt(() => create(name, date, false));
  return made;
}

/**
 * "Salva" of the open evening's card, under another name too. A date given
 * changes only after the questions, and with another name only in the copy.
 * False when nothing was saved.
 */
export async function saveOpen(typed, date) {
  if (date === undefined || date === ctx.S.sim.date) return (await saveAs(typed)) !== undefined;
  // The saved evening that is on screen, if one is: what a copy leaves alone.
  const original = live.api ? openName() : isOpen(ctx.S) ? ctx.S.name : '';
  const write = (name) => {
    if (original && name !== (live.api ? original : collapse(original))) return saveCopy(name, date);
    setDate(date);
    return save(name);
  };
  return (await saveAs(typed, write)) !== undefined;
}
