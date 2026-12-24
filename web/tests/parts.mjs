// Divides the browser test files into parts of about the same length, to be run
// at the same time on several machines.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The longest file first, each to the part with the least so far: the same
 * files always give the same parts.
 * @param {{name:string,size:number}[]} files
 * @returns {string[][]}
 */
export function divide(files, count) {
  const parts = Array.from({ length: count }, () => ({ size: 0, names: [] }));
  const byLength = [...files].sort((a, b) => b.size - a.size || (a.name < b.name ? -1 : 1));
  for (const { name, size } of byLength) {
    const least = parts.reduce((a, b) => (b.size < a.size ? b : a));
    least.size += size;
    least.names.push(name);
  }
  return parts.map((p) => p.names);
}

/** The test files of part `index`, from 1, out of `count`. */
export function partOf(dir, index, count) {
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.test.js'))
    .map((name) => ({ name, size: statSync(join(dir, name)).size }));
  return divide(files, count)[index - 1].map((name) => join(dir, name));
}
