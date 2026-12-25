// Writes times.json again from the log of a run of the browser tests in parts.
// Usage: gh run view <run> --log >run.log && node web/tests/times.mjs run.log
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TIMES } from './parts.mjs';

/** The line ui-coverage.mjs writes for each file it has run. */
export const timeLine = (name, seconds) => `File time: ${name} ${Math.round(seconds)} s`;

/** The times of a log over the old ones, only for the files that exist. */
export function newTimes(log, old, exists) {
  const found = [...log.matchAll(/File time: (\S+\.test\.js) (\d+) s\b/g)];
  if (!found.length) throw new Error('no file times in the log');
  const all = { ...old, ...Object.fromEntries(found.map(([, name, seconds]) => [name, Number(seconds)])) };
  return Object.fromEntries(
    Object.keys(all)
      .filter(exists)
      .sort()
      .map((name) => [name, all[name]]),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const log = readFileSync(process.argv[2], 'utf8');
  const exists = (name) => existsSync(fileURLToPath(new URL('e2e/' + name, import.meta.url)));
  const times = newTimes(log, JSON.parse(readFileSync(TIMES, 'utf8')), exists);
  writeFileSync(TIMES, JSON.stringify(times, null, 2) + '\n');
  console.log(`${Object.keys(times).length} files written to times.json`);
}
