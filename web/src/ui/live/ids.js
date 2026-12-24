let last = 0;

/**
 * A reservation id for shared editing: the time, then three random digits, and
 * never one already given here. A safe integer until the year 2255.
 */
export function sharedId(now = Date.now(), random = Math.random) {
  last = Math.max(last + 1, now * 1000 + Math.floor(random() * 1000));
  return last;
}
