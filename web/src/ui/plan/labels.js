// The text written on a table.
import { MODULE } from '../../tables/shape.js';

export const groupName = (name) => String(name ?? '').trim() || 'Senza nome';

export const peopleText = (n) => `${n} ${+n === 1 ? 'persona' : 'persone'}`;

export const seatsText = (n) => `${n} ${n === 1 ? 'posto' : 'posti'}`;

/**
 * @returns {{id: string, count: string, group: string, part: string, locked: boolean}}
 * count is the people, or people/seats when they differ; part is "1/2" for a
 * group divided between tables.
 */
export function tableText(t, g, tables, resById) {
  const res = t.p != null && resById(t.p);
  const same = res ? tables.filter((u) => u.p === t.p) : [];
  const divided = same.length > 1;
  const people = res && (divided ? t.pp : res.p);
  let count = seatsText(g.n);
  if (people) count = +people === g.n ? String(g.n) : `${people}/${g.n}`;
  return {
    id: g.id,
    count,
    group: res ? groupName(res.n) : '',
    part: divided ? `${same.indexOf(t) + 1}/${same.length}` : '',
    locked: !!t.lock,
  };
}

/**
 * What a table shows at one moment of the evening, in place of tableText: who
 * sits there, a reset in progress, or nobody. say is its whole name for a screen
 * reader.
 * @param {{state: 'seated'|'reset'|'free', people?: number, name?: string}} moment
 */
export function momentText(g, { state, people, name }) {
  const single = g.m.length === 1;
  const text = { id: g.id, count: '', group: '', part: '', locked: false };
  if (state === 'seated') {
    return {
      ...text,
      id: String(people),
      group: single ? '' : name,
      say: `${g.id}, ${name}, ${peopleText(people)}`,
    };
  }
  if (state === 'reset') return { ...text, id: single ? g.id : 'riassetto', say: `${g.id}, riassetto` };
  return { ...text, count: single ? String(g.n) : seatsText(g.n), say: `${g.id}, ${seatsText(g.n)}, libero` };
}

/** Largest font sizes on a table, in centimeters, and the smallest a group name is cut for. */
const NAME = 36;
const GROUP = 33;
const CUT = 29;
/** Room taken by the lock at the end of a table. */
export const LOCK = 24;

/**
 * Fits the text of a table of two modules or more on a side of length
 * centimeters: the largest size of each line, and the group name, shortened
 * when it would become too small. measure(text, weight) gives ems.
 */
export function fitLabel({ id, count, group, part }, length, locked, measure) {
  const space = length - 8 - (locked ? LOCK : 0);
  const name = Math.min(NAME, space / (measure(id, 700) + measure(' ' + count, 500)));
  const line = (text) => [text, part].filter(Boolean).join(' ');
  const wide = (text) => measure(line(text), 500) * CUT > space;
  let shown = group;
  const letters = Array.from(group);
  while (letters.length > 1 && wide(shown)) {
    letters.pop();
    shown = letters.join('').trimEnd() + '…';
  }
  const second = line(shown);
  return { name, group: second, second: second ? Math.min(GROUP, space / measure(second, 500)) : 0 };
}

/**
 * The same for a table of one module, which has the people under its name, or
 * the seats of a table nobody has. A lock sits in a corner, so the name of a
 * fixed table is narrower.
 */
export function fitSingle({ id, count, locked }, measure) {
  const space = MODULE - 8;
  const people = count.split(' ')[0];
  return {
    name: Math.min(NAME, (locked ? space - LOCK : space) / measure(id, 700)),
    group: people,
    second: Math.min(GROUP, space / measure(people, 500)),
  };
}
