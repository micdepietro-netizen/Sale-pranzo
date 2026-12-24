// Makes an arrangement of the search one that can be kept: takes out what is
// wrong until the judge accepts it.
import { lexLess } from '../layout/specs.js';

/** Work charged for a full analyze. */
export const CHECK_COST = 20000;

/** Takes all the units out and puts them back one at a time, keeping those the judge accepts. */
function* addBack(search) {
  const { places, judge } = search;
  const all = [...places.units];
  places.take(all);
  for (const unit of all) {
    places.restore([...places.units, unit]);
    places.charge(CHECK_COST);
    const { ok } = judge.accepts(places.units, search.plan().tables);
    yield* places.breathe();
    if (!ok) places.take([unit]);
  }
}

/**
 * Takes out what is wrong with the arrangement until the judge accepts it, and
 * stops as soon as it cannot beat the accepted one. A warning that names no
 * table sends the search back to the accepted arrangement; before there is one,
 * Judge.nearest chooses the unit to give up, or addBack those to keep.
 * @param {object} search the Search of plan.js
 * @param {{score:number[],units:object[]}|null} accepted the best so far
 * @returns {{plan:object,score:number[],units:object[]}|null} the arrangement now
 *   accepted, or null when the work ran out or the search went back
 */
export function* proven(search, accepted) {
  const { places, judge } = search;
  // With a plan already accepted, no check is started that the work cannot pay.
  const tooDear = () => {
    if (!accepted || places.work + CHECK_COST <= places.budget) return false;
    places.restore([...accepted.units]);
    return true;
  };
  for (;;) {
    if (tooDear()) return null;
    places.charge(CHECK_COST);
    const found = judge.analyze(search.units);
    let bad = found.bad;
    const { about } = found;
    yield* places.breathe();
    if (!bad.length && !about) {
      const plan = search.plan();
      if (tooDear()) return null;
      places.charge(CHECK_COST);
      const verdict = judge.accepts(search.units, plan.tables);
      yield* places.breathe();
      if (verdict.ok) {
        const { moves } = verdict;
        return { plan: { ...plan, moves, work: places.work }, score: search.score(), units: [...search.units] };
      }
      bad = verdict.bad;
    }
    if (!bad.length) {
      if (accepted) {
        places.restore([...accepted.units]);
        return null;
      }
      // No `about`: checkEvening refused the whole plan without saying where.
      if (!about) {
        yield* addBack(search);
        continue;
      }
      bad = [judge.nearest(search.units, about)];
    }
    places.take(bad);
    // Without them it may no longer beat the accepted one: nothing left to clean for.
    if (accepted && !lexLess(search.score(), accepted.score)) {
      places.restore([...accepted.units]);
      return null;
    }
  }
}
