// How Altro writes the date of an evening, and the name it proposes for a new one.

const WEEKDAYS = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];

const pad = (n) => String(n).padStart(2, '0');

/** 'YYYY-MM-DD' of the clock, in local time. */
export const dateOf = (clock) => `${clock.getFullYear()}-${pad(clock.getMonth() + 1)}-${pad(clock.getDate())}`;

/** "gio 31/12" */
export function dayLabel(date) {
  const [y, m, d] = date.split('-').map(Number);
  return `${WEEKDAYS[new Date(y, m - 1, d).getDay()]} ${d}/${m}`;
}

/** "gio 31/12/2026" */
export const fullDay = (date) => `${dayLabel(date)}/${date.slice(0, 4)}`;

/** "oggi, gio 24/12" or "gio 31/12" */
export const listDay = (date, clock = new Date()) => (date === dateOf(clock) ? 'oggi, ' : '') + dayLabel(date);

export const groupsLabel = (n) => (n === 1 ? '1 gruppo' : `${n} gruppi`);

/**
 * The date as a name, "31/12". Evenings are told apart by name, so a second one
 * of the same day gets a number.
 */
export function proposedName(date, names) {
  const [, m, d] = date.split('-').map(Number);
  const day = `${d}/${m}`;
  let name = day;
  for (let n = 2; names.includes(name); n++) name = `${day} (${n})`;
  return name;
}
