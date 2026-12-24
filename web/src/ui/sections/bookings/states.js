// The words of the list for an evening with a date or with times.
import { hhmm } from '../../../core/format.js';

/**
 * The second line of a row, from its reservationStates row.
 * @param {boolean} full whether no table was found for it
 */
export function stateNote(row, full = false) {
  if (row.state === 'none') {
    if (row.why === 'time') return 'senza tavolo, orario non valido';
    return full ? 'Senza tavolo, tutto pieno' : 'senza tavolo';
  }
  if (row.at === null) return 'orario non valido';
  if (row.state === 'seated') return 'seduto, fino alle ' + hhmm(row.until);
  if (row.state === 'expected') return 'atteso alle ' + hhmm(row.at);
  if (row.state === 'gone') return 'andato via alle ' + hhmm(row.at);
  if (row.state === 'late') return 'doveva liberare alle ' + hhmm(row.until);
  return 'fino alle ' + hhmm(row.until);
}
