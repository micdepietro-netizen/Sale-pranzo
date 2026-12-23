// What the search may keep and yield: nothing that the fixed tables do not
// already have by themselves.
import { analyze } from '../checks/analyze.js';
import { checkEvening } from '../evening/check.js';

/** A warning without the name of the other table at its end ("verso Q3", "a Q2"). */
const unnamed = (text) => text.replace(/ (?:[SRQ]\d+|\?)$/, '');

export class Judge {
  constructor(fixed, reservations, env, sim, limits) {
    this.fixed = fixed;
    this.args = [reservations, env, sim, limits];
    const alone = analyze(fixed, env);
    this.base = { V: alone.V.map((v) => new Set(v.map(unnamed))), msgs: new Set(alone.msgs) };
    this.judged = checkEvening(fixed, ...this.args);
  }

  /**
   * One full analyze of all the tables, each with the group of its unit that
   * needs the most seats: where it fits, the others do.
   * @param {{table:object,id:number}[]} placed the tables that are not fixed
   * @returns {{bad:number[],other:boolean}} which of them have warnings, and
   *   whether there is a new warning that names none of them
   */
  analyze(placed) {
    const n = this.fixed.length;
    const tables = [...this.fixed, ...placed.map(({ table, id }) => ({ ...table, p: id }))];
    const { V, msgs } = analyze(tables, this.args[1]);
    return {
      bad: placed.flatMap((_, i) => (V[n + i].length ? [i] : [])),
      other:
        msgs.some((m) => !this.base.msgs.has(m)) ||
        this.fixed.some((_, i) => V[i].some((m) => !this.base.V[i].has(unnamed(m)))),
    };
  }

  /** Whether checkEvening accepts the records of a plan, the fixed ones first. */
  accepts(records) {
    const { warnings, byTable } = checkEvening(records, ...this.args);
    const before = new Set(this.judged.warnings);
    return (
      byTable.every((texts, i) => {
        if (i >= this.fixed.length) return !texts.length;
        const own = new Set(this.judged.byTable[i].map(unnamed));
        return texts.every((m) => own.has(unnamed(m)));
      }) && warnings.every((w) => /^([SRQ]\d+|\?): /.test(w) || before.has(w))
    );
  }
}
