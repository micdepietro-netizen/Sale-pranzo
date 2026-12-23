// Saving an evening from the page: what the list and Altro share.
import { useEffect, useState } from 'preact/hooks';
import { shortDateTime } from '../../../core/format.js';
import { list, remove, save } from '../../actions/evenings.js';
import { ask } from '../../controls/Confirm.jsx';
import { ctx, rev } from '../../context.js';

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

/** The name saved under; nothing when there is none, or another evening is kept. */
export async function saveAs(typed) {
  const name = collapse(typed);
  if (!name) return;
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
  await save(name);
  if (old !== undefined && old !== name) await remove(old);
  return name;
}
