// Shared by the tests of the list of the moves.
import { movesList } from '../../src/evening/movelist.js';
import { makeEnv } from '../helpers.js';
import { SIM } from './made.kit.js';

export { SIM };
export const env = makeEnv();

/** The set-ups of service, or the whole list when there are none. */
export function listOf(tables, reservations, now, settings) {
  const all = movesList(tables, reservations, settings ? makeEnv(settings) : env, SIM, { now });
  const service = all.filter((e) => e.kind !== 'setup');
  return service.length ? service : all;
}

export const texts = (entry) => entry.moves.map((m) => m.text);
