// What is written on the plan and about it: the text of a table, the distances
// to show and the problems.
import { bbox, nearest, rdist } from '../../core/geometry.js';
import { G } from '../../core/grid.js';
import { buildFloor } from '../../plan/floor.js';
import { OBSTACLES, ROOMS, RQ_DOORS } from '../../plan/rooms.js';
import { seatGap, wallClearance } from '../../plan/rules.js';
import { modulesOverlap, tooCloseToWall } from '../../tables/geom.js';
import { MODULE } from '../../tables/shape.js';

export const groupName = (name) => String(name ?? '').trim() || 'Senza nome';

export const peopleText = (n) => `${n} ${+n === 1 ? 'persona' : 'persone'}`;

export const seatsText = (n) => `${n} ${n === 1 ? 'posto' : 'posti'}`;

/**
 * @returns {{id: string, count: string, group: string, part: string, locked: boolean}}
 * count is the people, or people/seats when they differ; part is "1/2" for a
 * group divided between tables. With full, a taken table says both numbers
 * also when they are equal, as on paper.
 */
export function tableText(t, g, tables, resById, full = false) {
  const res = t.p != null && resById(t.p);
  const same = res ? tables.filter((u) => u.p === t.p) : [];
  const divided = same.length > 1;
  const people = res && (divided ? t.pp : res.p);
  let count = seatsText(g.n);
  if (people) count = !full && +people === g.n ? String(g.n) : `${people}/${g.n}`;
  return {
    id: g.id,
    count,
    group: res ? groupName(res.n) : '',
    part: divided ? `${same.indexOf(t) + 1}/${same.length}` : '',
    locked: !!t.lock,
  };
}

/**
 * What a table shows at one moment of the evening, in place of tableText: who
 * sits there, a reset in progress, or nobody. say is its whole name for a screen
 * reader.
 * @param {{state: 'seated'|'reset'|'free', people?: number, name?: string}} moment
 */
export function momentText(g, { state, people, name }) {
  const single = g.m.length === 1;
  const text = { id: g.id, count: '', group: '', part: '', locked: false };
  if (state === 'seated') {
    return {
      ...text,
      id: String(people),
      group: single ? '' : name,
      say: `${g.id}, ${name}, ${peopleText(people)}`,
    };
  }
  if (state === 'reset') return { ...text, id: single ? g.id : 'riassetto', say: `${g.id}, riassetto` };
  return { ...text, count: single ? String(g.n) : seatsText(g.n), say: `${g.id}, ${seatsText(g.n)}, libero` };
}

/** Largest font sizes on a table, in centimeters, and the smallest a group name is cut for. */
const NAME = 36;
const GROUP = 33;
const CUT = 29;
/** Room taken by the lock at the end of a table. */
export const LOCK = 24;
/** Room left free around a name such as "Q10" on one module. */
const TWO_DIGITS = 14;

/**
 * Fits the text of a table of two modules or more on a side of length
 * centimeters: the largest size of each line, and the group name, shortened
 * when it would become too small. measure(text, weight) gives ems.
 */
export function fitLabel({ id, count, group, part }, length, locked, measure) {
  const space = length - 8 - (locked ? LOCK : 0);
  const name = Math.min(NAME, space / (measure(id, 700) + measure(' ' + count, 500)));
  const line = (text) => [text, part].filter(Boolean).join(' ');
  const wide = (text) => measure(line(text), 500) * CUT > space;
  let shown = group;
  const letters = Array.from(group);
  while (letters.length > 1 && wide(shown)) {
    letters.pop();
    shown = letters.join('').trimEnd() + '…';
  }
  const second = line(shown);
  return { name, group: second, second: second ? Math.min(GROUP, space / measure(second, 500)) : 0 };
}

/**
 * The same for a table of one module, which has the people under its name, or
 * the seats of a table nobody has. A lock sits in a corner, so the name of a
 * fixed table is narrower.
 */
export function fitSingle({ id, count, locked }, measure) {
  const space = MODULE - 8;
  const people = count.split(' ')[0];
  // From the tenth table on a name of three letters would touch the edges.
  const margin = /\d\d/.test(id) ? TWO_DIGITS : 0;
  return {
    name: Math.min(NAME, (space - Math.max(margin, locked ? LOCK : 0)) / measure(id, 700)),
    group: people,
    second: Math.min(GROUP, space / measure(people, 500)),
  };
}

/** Between tables: only those this close, edge to edge, in centimeters. */
const NEIGHBORS = 180;
/** From a table to a wall. */
const WALL_FROM = 5;
const WALL_TO = 130;

/** The floor the walls are checked on, built again only when doors or rooms change. */
let built;
function floorFor({ doors, merge }) {
  if (built?.doors !== doors || built.merge !== merge) built = { doors, merge, floor: buildFloor({ doors, merge }) };
  return built.floor;
}

/** From the back of a chair to the wall or the pillar behind it. */
function toWall([x, y, w, h, side], room, doors) {
  const midX = x + w / 2;
  const midY = y + h / 2;
  const R = ROOMS.find((r) => midX > r.x && midX < r.x + r.w && midY > r.y && midY < r.y + r.h) ?? ROOMS[room];
  const upright = side === 0 || side === 2;
  const sign = side === 0 || side === 3 ? -1 : 1;
  const back = [y, x + w, y + h, x][side];
  const edge = [R.y, R.x + R.w, R.y + R.h, R.x][side];
  // Closed doors are a wall too, and reach into Rettangolare.
  const pillars = (doors ? OBSTACLES : OBSTACLES.concat(RQ_DOORS))
    .filter(([ox, oy, ow, oh]) => (upright ? ox < x + w && ox + ow > x : oy < y + h && oy + oh > y))
    .map(([ox, oy, ow, oh]) => ([oy + oh, ox, oy, ox + ow][side] - back) * sign);
  // The grid of the checks moves a face by up to half a cell, which can put a
  // pillar just in front of the back of a chair against it.
  const cm = Math.max(0, Math.min((edge - back) * sign, ...pillars.filter((d) => d >= -G / 2)));
  const end = back + sign * cm;
  return { cm, line: upright ? [midX, back, midX, end] : [back, midY, end, midY] };
}

/**
 * The pillar or closed door that rects face on side, if one is nearer than the
 * wall cm away: the line ends on it.
 */
function inFront(rects, side, cm, doors) {
  const upright = side === 0 || side === 2;
  const sign = side === 0 || side === 3 ? -1 : 1;
  let found;
  for (const [x, y, w, h] of rects) {
    const back = [y, x + w, y + h, x][side];
    for (const [ox, oy, ow, oh] of doors ? OBSTACLES : OBSTACLES.concat(RQ_DOORS)) {
      const from = upright ? Math.max(x, ox) : Math.max(y, oy);
      const to = upright ? Math.min(x + w, ox + ow) : Math.min(y + h, oy + oh);
      const d = ([oy + oh, ox, oy, ox + ow][side] - back) * sign;
      // As in toWall(), a face just behind is against the table.
      if (to <= from || d < -G / 2 || Math.max(0, d) >= cm) continue;
      cm = Math.max(0, d);
      const mid = (from + to) / 2;
      const end = back + sign * cm;
      found = { cm, line: upright ? [mid, back, mid, end] : [back, mid, end, mid] };
    }
  }
  return found;
}

/**
 * Distances between near tables of one room and from tables to walls; tables
 * are their indexes. Every distance analyze() reports is here as bad, wherever
 * the tables are.
 */
export function allDistances(g, p) {
  const gap = seatGap(p);
  const all = [];
  const add = ([x1, y1, x2, y2], cm, bad, tables) => all.push({ x1, y1, x2, y2, cm, bad, tables });
  for (let i = 0; i < g.length; i++) {
    for (let j = i + 1; j < g.length; j++) {
      if (g[i].grp === g[j].grp) continue;
      const apart = rdist(g[i].bb, g[j].bb);
      const near = g[i].r === g[j].r && apart < NEIGHBORS;
      if (!near && apart >= gap) continue;
      let best = null;
      const contacts = [];
      for (const a of g[i].fp)
        for (const b of g[j].fp) {
          const q = nearest(a, b);
          if (!best || q[4] < best[4]) best = q;
          if (q[4] === 0) contacts.push([q[0], q[1], 0, 0]);
        }
      if (!best) continue;
      // The same limit as analyze().
      const bad = best[4] < gap - 0.01;
      if (!bad && !near) continue;
      if (best[4] > 0) add(best, best[4], bad, [i, j]);
      // Tables that overlap are said so, and have no number.
      else if (!modulesOverlap(g[i].m, g[j].m)) {
        const [x, y, w, h] = bbox(contacts);
        const at = [x + w / 2, y + h / 2];
        add([...at, ...at], 0, true, [i, j]);
      }
    }
  }
  const clearance = wallClearance(p);
  g.forEach((table, i) => {
    if (table.r < 0) return;
    // By side, the chair closest to a wall among those the checks report.
    const tight = [];
    for (const z of table.ch) {
      if (!clearance || !tooCloseToWall(z, table.r, clearance, floorFor(p))) continue;
      const found = toWall(z, table.r, p.doors);
      if (!tight[z[4]] || found.cm < tight[z[4]].cm) tight[z[4]] = found;
    }
    tight.forEach(({ line, cm }) => add(line, cm, true, [i]));
    const R = ROOMS[table.r];
    const [x, y, w, h] = table.bb;
    const midX = x + w / 2;
    const midY = y + h / 2;
    for (const [side, cm, line] of [
      [3, x - R.x, [R.x, midY, x, midY]],
      [1, R.x + R.w - x - w, [x + w, midY, R.x + R.w, midY]],
      [0, y - R.y, [midX, R.y, midX, y]],
      [2, R.y + R.h - y - h, [midX, y + h, midX, R.y + R.h]],
    ]) {
      if (tight[side]) continue;
      const near = inFront(table.fp, side, cm, p.doors);
      if (!near) {
        if (cm >= WALL_FROM && cm < WALL_TO) add(line, cm, false, [i]);
        // A few centimeters from a door or a pillar are said, none is not.
      } else if (Math.round(near.cm) > 0 && near.cm < WALL_TO) add(near.line, near.cm, false, [i]);
    }
  });
  return all;
}

/** The pill of a label, in pixels: larger on a near view, and for a bad one. */
export function pillSize(bad, k) {
  if (k > 0.5) return { w: 25, h: 18 };
  return bad ? { w: 22, h: 17 } : { w: 19, h: 14.5 };
}

/**
 * The zoom the labels are chosen for: a step under k, so that a zoom does not
 * choose them again at each movement, on the same side of the change of size.
 */
export const zoomStep = (k) =>
  Math.max(0.5 * 1.1 ** (Math.ceil(Math.log(k / 0.5) / Math.log(1.1)) - 1), k > 0.5 ? 0.5001 : 0);

/** What is shown without a problem, on the touched table or with the road. */
const SHOWN = 90;

/**
 * The bad distances and, of those show takes, the ones up to 90 cm, in the order
 * in which they get a place: the bad ones, then the smaller.
 */
export function shownDistances(all, show) {
  return all
    .filter((d) => d.bad || (Math.round(d.cm) <= SHOWN && show(d)))
    .sort((a, b) => b.bad - a.bad || a.cm - b.cm);
}

/**
 * The distances to write at scale k: the bad ones always, those of the touched
 * table and, with road, all of them up to 90 cm. Where two labels would cover
 * each other the bad one stays, then the smaller.
 */
export function pickDistances(all, { road, selected, k }) {
  const wanted = shownDistances(all, (d) => road || d.tables.includes(selected));
  const kept = [];
  return wanted.filter((d) => {
    const { w, h } = pillSize(d.bad, k);
    const x = ((d.x1 + d.x2) / 2) * k;
    const y = ((d.y1 + d.y2) / 2) * k;
    if (kept.some((o) => Math.abs(o.x - x) < (o.w + w) / 2 && Math.abs(o.y - y) < (o.h + h) / 2)) return false;
    kept.push({ x, y, w, h });
    return true;
  });
}

/** The longest short text, for the capsule of a narrow phone. */
const LONGEST = 27;

/** A name cut so that the whole line stays short. */
export function fitted(before, name, after = '') {
  const room = LONGEST - before.length - after.length;
  const letters = Array.from(String(name));
  if (letters.join('').length <= room) return before + name + after;
  while (letters.length && letters.join('').length >= room) letters.pop();
  return before + letters.join('').trimEnd() + '…' + after;
}

/** The entrances and the lane from them, as analyze() says them. */
const ENTRANCE = /^Ingresso (.+): meno di \d+ cm liberi$/;
const LANE = /^La corsia da \d+ cm dall’ingresso .+ non arriva in (.+)$/;
const UNREACHABLE = 'Non raggiungibile';

function general(message) {
  const entrance = ENTRANCE.exec(message);
  if (entrance) return `Ingresso ${entrance[1] === 'Rettangolare' ? 'Rettang.' : entrance[1]} stretto`;
  const lane = LANE.exec(message);
  if (lane) return `${lane[1]} senza corsia`;
  const said = EVENING.find(([pattern]) => pattern.test(message));
  return said ? said[1](said[0].exec(message)[1]) : 'Pianta: da controllare';
}

/** What only the checks of a whole evening say, with its short form. */
const EVENING = [
  [/^Servono (\d+) tavoli/, (n) => `Servono ${n} tavoli`],
  [/^Alle (\S+): un tavolo non può/, (at) => `${at}: tavolo bloccato`],
  [/^Alle \S+: servono \d+ spostamenti per (.+), il limite/, (name) => fitted('', name, ': troppi spostamenti')],
  [/^(.+): il suo tavolo non è pronto/, (name) => fitted('', name, ': tavolo non pronto')],
  [/^[^:]+: (.+) attende, prenotazione \S+$/, (name) => fitted('', name, ': tavolo non pronto')],
];

const TABLE_SHORTS = [
  ['Fuori sala', 'fuori sala'],
  ['Occupa una zona', 'in zona libera'],
  ['Sedie a meno', 'sedie troppo al muro'],
  [UNREACHABLE, 'non raggiungibile'],
];

/** The mirrored lines about two tables. */
const PAIRS = [
  [/^Solo (\d+) cm di passaggio verso (.+)$/, (cm) => [`solo ${cm} cm di passaggio`, `: solo ${cm} cm`]],
  [/^Sovrapposto a (.+)$/, () => ['sovrapposti', ': sovrapposti']],
];

/**
 * Everything to say about the plan, problems first: text in full, short for the
 * capsule, the indexes of the tables involved. ok marks what is only
 * information. ctx is the state with its analysis, as in the messages of today.
 */
export function problems({ S, A, unplaced, autoSplit }) {
  const list = [];
  const add = (ok, text, short, tables = []) => list.push({ ok, text, short, tables });
  const resById = (id) => S.res.find((r) => r.id === id);
  const tablesOf = (id) => S.tables.flatMap((t, i) => (t.p === id ? [i] : []));

  for (const id of unplaced) {
    const r = resById(id);
    if (!r || tablesOf(id).length) continue;
    const big = +r.p >= 40 && !(S.p.merge && S.p.doors);
    const hint = big
      ? '. I tavoli di un gruppo stanno in una sola sala: per un gruppo così grande attiva «Porte tra Rettangolare e Quadrata aperte» e/o «Saletta e Rettangolare come sala unica».'
      : '';
    add(false, `Non c’è posto per ${r.n} (${r.p} persone)${hint}`, fitted('Senza posto: ', r.n));
  }
  // An arrangement divided these; how many tables they have is what counts now.
  for (const [id] of autoSplit) {
    const r = resById(id);
    const tables = tablesOf(id);
    const n = tables.length;
    if (r && n > 1) {
      add(
        true,
        `${r.n} (${r.p} persone) diviso in ${n} tavoli per farlo stare`,
        fitted('', r.n, `: diviso in ${n}`),
        tables,
      );
      // The word stays when the name leaves room for it.
      const last = list.at(-1);
      if (String(r.n).length + `: diviso in ${n} tavoli`.length <= LONGEST)
        last.short = `${r.n}: diviso in ${n} tavoli`;
    }
  }
  const assigned = new Set(S.tables.map((t) => t.p).filter((p) => p != null));
  const without = S.res.filter((r) => !assigned.has(r.id) && !unplaced.includes(r.id));
  if (assigned.size && without.length) {
    const short = without.length > 1 ? `${without.length} gruppi senza tavolo` : fitted('Senza tavolo: ', without[0].n);
    add(false, `Senza tavolo assegnato: ${without.map((r) => r.n).join(', ')}`, short);
  }
  for (const m of A.msgs) {
    const i = A.waits?.get(m) ?? -1;
    add(false, m, general(m), i < 0 ? [] : [i]);
    // A touch leads to the table, which is not marked for it: as for a late group.
    if (i >= 0) list.at(-1).unmarked = true;
  }

  // One problem for both lines about a passage, and for all tables of a group.
  const seen = new Map();
  const once = (key, i, text, short) => {
    const found = seen.get(key);
    if (!found) {
      add(false, text, short, [i]);
      seen.set(key, list.at(-1));
    } else if (!found.tables.includes(i)) found.tables.push(i);
  };
  A.V.forEach((messages, i) => {
    const id = A.g[i].id;
    for (const m of messages) {
      const pair = PAIRS.map(([pattern, say]) => [pattern.exec(m), say]).find(([found]) => found);
      if (pair) {
        const [found, say] = pair;
        const other = found.at(-1);
        const j = A.g.findIndex((x) => x.id === other);
        const [first, second] = [id, other].sort((a, b) => a.localeCompare(b, 'it', { numeric: true }));
        const [text, short] = say(found[1]);
        once(
          `${Math.min(i, j)} ${Math.max(i, j)} ${text}`,
          i,
          `${first} e ${second}: ${text}`,
          `${first} e ${second}${short}`,
        );
        continue;
      }
      const party = S.tables[i].p != null && resById(S.tables[i].p);
      if (party && m.startsWith(`I tavoli di ${party.n} `)) {
        once(`${party.id} ${m}`, i, m, fitted('', party.n, ': sale diverse'));
      } else if (party && m.startsWith(`${party.n}: servono `)) {
        once(`${party.id} ${m}`, i, m, fitted('', party.n, ': mancano posti'));
      } else {
        const short = TABLE_SHORTS.find(([start]) => m.startsWith(start));
        add(false, `${id}: ${m}`, `${id}: ${short ? short[1] : 'da controllare'}`, [i]);
      }
    }
  });
  return list.sort((a, b) => a.ok - b.ok);
}

/** What is wrong with each of count tables, of the list of problems(). */
export function tableProblems(list, count) {
  const wrong = list.filter((p) => !p.ok && !p.unmarked);
  return Array.from({ length: count }, (_, i) => {
    const about = wrong.filter((p) => p.tables.includes(i)).map((p) => p.short.replace(/^.*?: /, ''));
    return [...new Set(about)].join(', ');
  });
}

/**
 * The light analysis of a drag, with what only the grid finds taken from the
 * last full one, so that a problem does not go away under the finger.
 */
export function withGrid(light, full) {
  return {
    ...light,
    msgs: full.msgs,
    V: light.V.map((v, i) => v.concat((full.V[i] ?? []).filter((m) => m.startsWith(UNREACHABLE)))),
  };
}

/**
 * The analysis the passages are drawn from: a light one in which no table moved
 * since the last full one has nothing new to show.
 */
export function passagesOf(A, full) {
  if (A.main || A.g.length !== full?.g.length) return A;
  return A.g.every((g, i) => String(g.fp) === String(full.g[i].fp)) ? full : A;
}

/** The mark of a problem table, in pixels: its radius and the air a number leaves it. */
const MARK = 7;
const AIR = 3;

/**
 * Where the "!" of a table goes: the first corner, from the top left, that none
 * of the numbers written at scale k touches, or else the freest. x and y are
 * the corner in centimeters, dx and dy the center of the mark from it in pixels.
 */
export function markCorner(modules, numbers, k, { locked = false } = {}) {
  // Further out on a far view, where a table is only a few pixels.
  const inset = MARK - Math.min(4, 14 * k);
  const corner = (right, bottom) => {
    const sx = right ? -1 : 1;
    const sy = bottom ? -1 : 1;
    const [x, y] = modules.reduce((a, b) => (((b[1] - a[1]) * sy || (b[0] - a[0]) * sx) < 0 ? b : a));
    return { x: x + (right ? MODULE : 0), y: y + (bottom ? MODULE : 0), dx: -sx * inset, dy: -sy * inset };
  };
  /** The air between the mark and the nearest number, under zero where they cross. */
  const air = ({ x, y, dx, dy }) =>
    Math.min(
      ...numbers.map((d) => {
        const { w, h } = pillSize(d.bad, k);
        return Math.max(
          Math.abs(x * k + dx - ((d.x1 + d.x2) / 2) * k) - w / 2 - MARK,
          Math.abs(y * k + dy - ((d.y1 + d.y2) / 2) * k) - h / 2 - MARK,
        );
      }),
    );
  // The lock of a single module has the top right corner.
  const lock = locked && modules.length === 1;
  const corners = [corner(false, false), !lock && corner(true, false), corner(false, true), corner(true, true)].filter(
    Boolean,
  );
  // With numbers all round, as on the road seen from far, the freest one.
  return corners.find((c) => air(c) >= AIR) ?? corners.reduce((a, b) => (air(b) > air(a) ? b : a));
}
