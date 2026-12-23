// Saving an evening from the page: what the list and Altro share.
import { useEffect, useState } from 'preact/hooks';
import { shortDateTime } from '../../../core/format.js';
import { list, save } from '../../actions/evenings.js';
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

/** The name saved under; nothing when there is none, or another evening is kept. */
export async function saveAs(typed) {
  const name = typed.replace(/\s+/g, ' ').trim();
  if (!name) return;
  if (name !== ctx.S.opened && (await list()).some((e) => e.name === name)) {
    const yes = await ask({
      title: `Sostituire «${name}»?`,
      text: 'Esiste già una serata con questo nome: al suo posto viene salvata questa pianta.',
      action: 'Sostituisci',
    });
    if (!yes) return;
  }
  await save(name);
  return name;
}
