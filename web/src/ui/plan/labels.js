// The text written on a table.

/**
 * @returns {{id: string, count: string, group: string, part: string, locked: boolean}}
 * count is the people, or people/seats when they differ; part is "1/2" for a
 * group divided between tables.
 */
export function tableText(t, g, tables, resById) {
  const res = t.p != null && resById(t.p);
  const same = res ? tables.filter((u) => u.p === t.p) : [];
  const divided = same.length > 1;
  const people = res && (divided ? t.pp : res.p);
  let count = `${g.n} posti`;
  if (people) count = +people === g.n ? String(g.n) : `${people}/${g.n}`;
  return {
    id: g.id,
    count,
    group: res ? String(res.n) : '',
    part: divided ? `${same.indexOf(t) + 1}/${same.length}` : '',
    locked: !!t.lock,
  };
}
