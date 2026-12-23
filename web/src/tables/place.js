// Posizione dei tavoli nelle sale.
import { roomAt } from '../plan/rooms.js';
import { heightOf, widthOf } from './shape.js';

/** Sala in cui cade il centro del tavolo, o -1. */
export function roomOfTable(t, merge) {
  return roomAt(t.x + widthOf(t) / 2, t.y + heightOf(t) / 2, merge);
}
