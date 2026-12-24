// What the notices of shared editing say.
import { lasting, notice } from '../view.js';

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
  const who = by === null ? 'da altri dispositivi' : by ? `da ${by}` : 'da un altro dispositivo';
  const names = items.map((i) => i.name);
  return `${subject(names, where)} ${many ? 'sono stati' : 'è stato'} ${verb}${many ? 'i' : 'o'} ${who}`;
}

/** Changes not sent; evening only when it is not the one on screen. */
const notSent = (items, by, evening) =>
  what(items, by, evening) +
  (items.length > 1 ? ': le tue modifiche non sono state inviate' : ': la tua modifica non è stata inviata');

export const notUndone = (items, by) => `${what(items, by)}: non si può annullare`;

const AFTER_DELETION = {
  here: 'le modifiche ora restano su questo.',
  away: 'le tue modifiche non sono state inviate.',
  both: 'quelle sullo schermo restano su questo, le altre non sono state inviate.',
};

/** Evenings deleted by others; onScreen when the plan shown is still that one. */
function deletions([first, ...rest]) {
  const all = [first, ...rest];
  const subject = !rest.length
    ? `La serata «${first.name}» è stata eliminata`
    : `La serata «${first.name}» e ${rest.length === 1 ? 'un’altra' : `altre ${rest.length}`} sono state eliminate`;
  const here = all.some((e) => e.onScreen);
  const away = all.some((e) => !e.onScreen);
  return `${subject} da un altro dispositivo: ${AFTER_DELETION[here && away ? 'both' : here ? 'here' : 'away']}`;
}

export const deleted = (name, onScreen) => deletions([{ name, onScreen }]);

/** Says something that stays: {kind: 'unsent', items, by, evening} or {kind: 'deleted', name, onScreen}. */
export function keep(entry) {
  const others = lasting
    .peek()
    .filter((e) => !(entry.kind === 'deleted' && e.kind === 'deleted' && e.name === entry.name));
  lasting.value = [...others, entry];
}

/** The one value of all, or otherwise. */
const shared = (values, otherwise) => (values.every((v) => v === values[0]) ? values[0] : otherwise);

/** What the notice that stays says, short however many are joined in it. */
export function lastingText(entries) {
  const out = [];
  const unsent = entries.filter((e) => e.kind === 'unsent');
  if (unsent.length) {
    const items = new Map(unsent.flatMap((e) => e.items.map((i) => [`${e.evening} ${i.name}`, i])));
    const evening = shared(
      unsent.map((e) => e.evening),
      null,
    );
    const where = evening === null ? ' (in più serate)' : evening && ` nella serata «${evening}»`;
    const by = shared(
      unsent.map((e) => e.by),
      null,
    );
    out.push(notSent([...items.values()], by, where));
  }
  const gone = entries.filter((e) => e.kind === 'deleted');
  if (gone.length) out.push(deletions(gone));
  return out.join('. ');
}
