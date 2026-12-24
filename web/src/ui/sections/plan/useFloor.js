// The floor Pianta works on at the minute shown: which records stand, the
// distances between them and the analysis the passages are drawn from.
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { analyze } from '../../../checks/analyze.js';
import { standOf } from '../../../evening/stand.js';
import { seatedByRoom } from '../../../evening/states.js';
import { select } from '../../actions/tables.js';
import { ctx, env } from '../../context.js';
import { drawnNow, standing } from '../../plan/atMinute.js';
import { eveningNow, presentMinute, shownMinute } from '../../moment.js';
import { allDistances } from '../../plan/labels.js';
import { press } from '../../plan/pointer.js';

/**
 * indexes are those of the records on the floor, all of them for an evening that
 * is not timed; live is as Plan takes it, or null.
 */
export function useFloor() {
  const { S, A } = ctx;
  const indexes = standing();
  const live = drawnNow();
  const key = indexes ? indexes.join() : '';
  const floor = indexes ?? S.tables.map((_, i) => i);
  const geometry = useMemo(() => floor.map((i) => A.g[i]), [A, key]);
  // In the indexes of all the tables, as Plan and the touched table are.
  const near = useMemo(
    () => allDistances(geometry, S.p).map((d) => ({ ...d, tables: d.tables.map((i) => floor[i]) })),
    [geometry],
  );
  useFollowing(live);
  return { indexes: floor, live, geometry, near, seated: live && seatedNow() };
}

/** The people at a table at the minute shown, room by room. */
function seatedNow() {
  const options = { at: shownMinute(), now: presentMinute(), evening: eveningNow() };
  return seatedByRoom(ctx.S.tables, ctx.S.res, env(), ctx.S.sim, options).map((r) => r.seated);
}

/**
 * When the minute passes and the touched record leaves the floor, the record
 * that stands in its place is touched; with none, nothing is.
 */
function useFollowing(live) {
  const lost = !!live && ctx.sel >= 0 && !live[ctx.sel];
  const touched = useRef(null);
  if (!lost) touched.current = ctx.S.tables[ctx.sel] ?? null;
  useLayoutEffect(() => {
    const t = touched.current;
    // A table being dragged is not let go of.
    if (!lost || press.peek() || !t) return;
    const next = standOf(ctx.S.tables, t).find((u) => live[ctx.S.tables.indexOf(u)]);
    select(next ? ctx.S.tables.indexOf(next) : -1);
  }, [lost, ctx.sel]);
}

/**
 * The full analysis of the floor alone, for the passages of a timed evening, or
 * null. Made only while they are wanted and nothing is dragged.
 */
export function useFloorPassages(indexes, timed, wanted) {
  const last = useRef(null);
  const due = timed && wanted && press.value !== 'drag';
  const key = indexes.map((i) => JSON.stringify(ctx.S.tables[i])).join();
  return useMemo(() => {
    if (!timed) return null;
    if (due) {
      const tables = indexes.map((i) => ctx.S.tables[i]);
      last.current = analyze(tables, env());
    }
    return last.current;
  }, [timed, due, key]);
}
