// What the notices of shared editing say.
import { notice } from '../view.js';

/** Shown after what is already there, so that none takes the place of another. */
export function tell(text) {
  const shown = notice.peek();
  if (!shown.includes(text)) notice.value = shown ? `${shown}. ${text}` : text;
}

/** "Q4", "Q4 e un altro", "Q4 e altri 2"; where goes after the first. */
const subject = ([first, ...rest], where) =>
  `${first}${rest.length ? (rest.length === 1 ? ' e un altro' : ` e altri ${rest.length}`) : ''}${where}`;

/** items: [{name, gone}], all masculine in Italian. */
function what(items, by, where = '') {
  const gone = items.filter((i) => i.gone).length;
  const verb = gone === items.length ? 'eliminat' : 'cambiat';
  const many = items.length > 1;
  const who = by ? `da ${by}` : 'da un altro dispositivo';
  const names = items.map((i) => i.name);
  return `${subject(names, where)} ${many ? 'sono stati' : 'è stato'} ${verb}${many ? 'i' : 'o'} ${who}`;
}

/** Changes not sent; evening only when it is not the one on screen. */
export const notSent = (items, by, evening) =>
  what(items, by, evening ? ` nella serata «${evening}»` : '') +
  (items.length > 1 ? ': le tue modifiche non sono state inviate' : ': la tua modifica non è stata inviata');

export const notUndone = (items, by) => `${what(items, by)}: non si può annullare`;

/** The evening was deleted: onScreen when the plan shown is still that one. */
export const deleted = (name, onScreen) =>
  `La serata «${name}» è stata eliminata da un altro dispositivo: ` +
  (onScreen ? 'le modifiche ora restano su questo.' : 'le tue modifiche non sono state inviate.');
