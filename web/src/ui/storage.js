// Salvataggio nel browser.
import { snapshot } from '../state/restore.js';
import { ctx } from './context.js';
import { section } from './view.js';

export const STORAGE_KEY = 'simSale2';

export const currentSnapshot = () => snapshot(ctx.S, section.value);

export function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(currentSnapshot()));
  } catch {
    // Spazio esaurito o archiviazione disattivata: si continua senza salvare.
  }
}

export function load() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}
