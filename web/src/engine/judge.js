// What the search may keep and yield: nothing that the fixed tables do not
// already have by themselves. When something is wrong it says which units to
// give up.
import { analyze } from '../checks/analyze.js';
import { edt } from '../core/distance.js';
import { N, cells } from '../core/grid.js';
import { checkEvening } from '../evening/check.js';
import { ENTRANCES, LINKS, ROOMS } from '../plan/rooms.js';
import { roomOfTable } from '../tables/place.js';
import { chairZones, modulesOf, rectOf } from '../tables/shape.js';

/** Where the aisle enters each room: the opening of the Saletta, the two entrances. */
const DOORS = [LINKS[0], ENTRANCES[0].seed, ENTRANCES[1].seed];

/** A warning without the name of the other table at its end ("verso Q3", "a Q2"). */
const unnamed = (text) => text.replace(/ (?:[SRQ]\d+|\?)$/, '');

/** The texts of a record as they are compared from one check to another. */
export const textsOf = (texts) => new Set(texts.map(unnamed));

/**
 * What a checkEvening says that an earlier one did not.
 * @param {{general:string[],byTable:string[][]}} now
 * @param {{general:string[]}} before
 * @param {(i:number)=>Set<string>|undefined} had textsOf what record i of now had before
 * @returns {{records:number[],general:boolean}} the records of now with a new
 *   text, and whether there is a new warning that names no table
 */
export function newWarnings(now, before, had) {
  const known = new Set(before.general);
  return {
    records: now.byTable.flatMap((texts, i) => (texts.every((m) => had(i)?.has(unnamed(m))) ? [] : [i])),
    general: now.general.some((w) => !known.has(w)),
  };
}

/**
 * @typedef {{cells:Uint8Array,rooms:number[]}} About what a warning naming no unit
 * is about: the cells marked, and the rooms the main aisle no longer reaches
 */

/** The records of a unit: at each table, one group after the other. */
export function records({ chain, tables }) {
  const { groups } = chain;
  return tables.flatMap((t) =>
    groups.map((g, i) => ({
      ...t,
      h: [...t.h],
      p: g.id,
      ...(i > 0 && { s: groups[i - 1].ready }),
      ...(i < groups.length - 1 && { e: g.ready }),
    })),
  );
}

export class Judge {
  constructor(fixed, reservations, env, sim, limits) {
    this.fixed = fixed;
    this.env = env;
    this.args = [reservations, env, sim, limits];
    const alone = analyze(fixed, env);
    this.base = { V: alone.V.map(textsOf), msgs: new Set(alone.msgs) };
    this.judged = checkEvening(fixed, ...this.args);
    this.had = this.judged.byTable.map(textsOf);
  }

  /**
   * One full analyze of all the tables, each with the largest group of its unit:
   * where it fits, the others do.
   * @returns {{bad:object[],about:About|null}} the units whose tables have
   *   warnings; if there is none, `about` tells what a new warning naming no unit
   *   is about, or is null when nothing is wrong
   */
  analyze(units) {
    const n = this.fixed.length;
    // Units on fixed tables add none: those tables are all here.
    const own = units.filter((u) => !u.places);
    const owners = own.flatMap((unit) => unit.tables.map((table) => ({ unit, table })));
    const tables = owners.map(({ unit, table }) => {
      const { id } = unit.chain.groups.find((g) => g.p === unit.chain.people);
      return { ...table, p: id };
    });
    const { V, msgs, main } = analyze([...this.fixed, ...tables], this.env);
    const bad = new Set(owners.filter((_, i) => V[n + i].length).map(({ unit }) => unit));
    const wrong = this.fixed.filter((_, i) => V[i].some((m) => !this.base.V[i].has(unnamed(m))));
    const general = msgs.some((m) => !this.base.msgs.has(m));
    return { bad: [...bad], about: !bad.size && (general || wrong.length) ? this.about(wrong, main) : null };
  }

  /**
   * checkEvening on the records of a plan, the fixed ones first.
   * @returns {{ok:boolean,wrong:number[],moves:object[]}} wrong: the records with new texts
   */
  verdict(plan) {
    const now = checkEvening(plan, ...this.args);
    // A record that is not fixed had no text before: any text of its own is new.
    const { records: wrong, general } = newWarnings(now, this.judged, (i) => this.had[i]);
    return { ok: !wrong.length && !general, wrong, moves: now.moves };
  }

  /**
   * verdict on the plan of the units.
   * @returns {{ok:boolean,bad:object[],moves:object[]}} bad: the units whose records
   *   have texts; empty when a refusal names none
   */
  accepts(units, plan) {
    const n = this.fixed.length;
    const { ok, wrong, moves } = this.verdict(plan);
    const owners = units.flatMap((unit) => records(unit).map(() => unit));
    const bad = new Set(wrong.filter((i) => i >= n).map((i) => owners[i - n]));
    return { ok, bad: [...bad], moves };
  }

  /**
   * The fixed tables named, and the doors of the rooms the main aisle does not
   * reach; with neither, everything counts alike.
   * @param {object[]} [wrong] fixed tables with a new warning
   * @param {Uint8Array} [main] cells the main aisle reaches, as analyze gives them
   * @returns {About}
   */
  about(wrong = [], main) {
    const marked = new Uint8Array(N);
    const mark = (rect) => cells(rect, (c) => (marked[c] = 1));
    const rooms = ROOMS.flatMap((R, r) => {
      let reached = !main;
      cells([R.x, R.y, R.w, R.h], (c) => (reached ||= !!main[c]));
      return reached ? [] : [r];
    });
    for (const r of rooms) mark(DOORS[r]);
    for (const t of wrong) mark(rectOf(t));
    return { cells: marked, rooms };
  }

  /**
   * The unit to give up when a warning names none: among those in a room the
   * aisle does not reach, or else among all, the one with a table or chair
   * nearest to what the warning is about; the latest of equals.
   * @param {About} about
   */
  nearest(units, { cells: marked, rooms }) {
    const d = edt(marked);
    const { merge, chair } = this.env.p;
    // Giving up a unit on fixed tables frees no floor: only when there is nothing else.
    const moved = units.filter((u) => !u.places);
    const inside = moved.filter((u) => u.tables.some((t) => rooms.includes(roomOfTable(t, merge))));
    let best = null;
    let least = Infinity;
    for (const unit of inside.length ? inside : moved.length ? moved : units) {
      let near = Infinity;
      for (const t of unit.tables) {
        for (const rect of [...modulesOf(t), ...chairZones(t, chair)])
          cells(rect, (c) => (near = Math.min(near, d[c])));
      }
      if (near <= least) [best, least] = [unit, near];
    }
    return best;
  }
}
