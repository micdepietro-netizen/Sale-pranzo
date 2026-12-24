// Divides the browser test files into parts of about the same length, to be run
// at the same time on several machines, each running two files at a time.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** The seconds each browser test file takes, written by times.mjs. */
export const TIMES = new URL('times.json', import.meta.url);

/** How many test files a machine runs at once. */
export const LANES = 2;

/**
 * The longest file first, each to the lane with the least so far, then the
 * lanes in pairs, a long one with a short one: the same files always give the
 * same parts. Each part lists its files longest first, the order to start them.
 * @param {{name:string,seconds:number}[]} files
 * @returns {string[][]}
 */
export function divide(files, count) {
  const longest = (a, b) => b.seconds - a.seconds || (a.name < b.name ? -1 : 1);
  const lanes = Array.from({ length: count * LANES }, () => ({ seconds: 0, files: [] }));
  for (const file of [...files].sort(longest)) {
    const least = lanes.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    least.seconds += file.seconds;
    least.files.push(file);
  }
  return Array.from({ length: count }, (_, i) =>
    [...lanes[i].files, ...lanes[lanes.length - 1 - i].files].sort(longest).map((f) => f.name),
  );
}

/**
 * The seconds of each file: those of times, and for a file not listed there
 * its size at the average rate of the listed ones.
 * @param {{name:string,size:number}[]} files
 * @param {Record<string,number>} times
 */
export function estimate(files, times) {
  const listed = files.filter((f) => f.name in times);
  const sum = (value) => listed.reduce((total, f) => total + value(f), 0);
  const rate = listed.length ? sum((f) => times[f.name]) / sum((f) => f.size) : 1;
  return files.map(({ name, size }) => ({ name, seconds: times[name] ?? size * rate }));
}

/** The test files of part `index`, from 1, out of `count`. */
export function partOf(dir, index, count) {
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.test.js'))
    .map((name) => ({ name, size: statSync(join(dir, name)).size }));
  const times = JSON.parse(readFileSync(TIMES, 'utf8'));
  return divide(estimate(files, times), count)[index - 1].map((name) => join(dir, name));
}
