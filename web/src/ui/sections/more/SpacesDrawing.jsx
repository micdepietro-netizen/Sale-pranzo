// A corner of a room drawn to scale, in centimeters, with the minimum spaces
// in force. The one being changed is marked.

/** The field that takes the place of each distance while the party rules hold. */
const PARTY = { seat: 'frow', side: 'fside' };
/** Size of the drawing at the values the picture was made with. */
const WIDTH = 470;
const HEIGHT = 318;
/** Wall face, top of the first row of tables, side of a module. */
const WALL = 12;
const TOP = 75;
const MODULE = 80;
/** Far enough to fill any box. */
const FAR = 3000;

export function SpacesDrawing({ p, hot, label }) {
  // Which distance of the drawing is marked, and the value of each.
  const marked = hot === 'frow' ? 'seat' : hot === 'fside' ? 'side' : hot;
  const value = (key) => {
    const party = PARTY[key];
    return party && (hot === party || (p.party && hot !== key)) ? p[party] : p[key];
  };
  const chair = p.chair;
  const seat = value('seat');
  const side = value('side') || 35;
  const wall = p.wallc || 0;
  // With the party rules there is no lane, unless its width is being changed.
  const lane = !p.party || hot === 'main';

  const t1 = WALL + wall + chair;
  const t2 = t1 + 2 * MODULE + side;
  const after = t2 + MODULE;
  const t3 = after + (lane ? p.main : side);
  const t4 = t3 + 2 * MODULE + side;
  const bottom = TOP + MODULE;
  const below = bottom + 2 * chair + seat;
  const width = Math.max(WIDTH, t3 + 18);
  const height = Math.max(HEIGHT, below + 30);
  /** Keeps the labels the same size on screen when the drawing shrinks. */
  const k = Math.max(width / WIDTH, height / HEIGHT);

  const seats = (x, y, n) =>
    Array.from({ length: n }, (_, i) => (
      <g key={i}>
        {[y - chair * 0.8, y + MODULE + chair * 0.18].map((at) => (
          <rect key={at} class="chair" x={x + i * MODULE + 20} y={at} width="40" height={chair * 0.62} rx="8" />
        ))}
      </g>
    ));
  const tables = [TOP, below].flatMap((y) =>
    [
      [t1, 2],
      [t2, 1],
      [t3, 2],
      [t4, 2],
    ].map(([x, n]) => (
      <g key={`${x} ${y}`}>
        {seats(x, y, n)}
        <rect class="top" x={x} y={y} width={n * MODULE} height={MODULE} rx="10" />
      </g>
    )),
  );

  const measure = (key, x1, y1, x2, y2, v) => {
    const x = Math.max((x1 + x2) / 2, 17 * k);
    const y = (y1 + y2) / 2;
    return (
      <g key={key} class={key === marked ? 'measure marked' : 'measure'}>
        <path d={`M${x1} ${y1}L${x2} ${y2}`} stroke-width={(key === marked ? 4 : 2) * k} />
        <rect x={x - 16 * k} y={y - 11 * k} width={32 * k} height={22 * k} rx={11 * k} />
        <text x={x} y={y + 4.8 * k} font-size={13.5 * k}>
          {v}
        </text>
      </g>
    );
  };
  const areas = {
    chair: [t1, bottom, t2 + MODULE - t1, chair],
    seat: [t1, bottom + chair, t2 + MODULE - t1, seat],
    side: [t1 + 2 * MODULE, TOP, side, MODULE],
    wallc: [WALL, TOP, wall, MODULE],
  };
  const area = areas[marked];
  const middle = after + p.main / 2;

  return (
    <svg
      class="spaces-drawing"
      role="img"
      aria-label={label}
      viewBox={`0 ${WALL} ${width} ${height - WALL}`}
      preserveAspectRatio="xMinYMin meet"
    >
      <rect class="floor" x={WALL} y={-FAR} width={FAR} height={2 * FAR} />
      {lane && (
        <rect class={marked === 'main' ? 'lane marked' : 'lane'} x={after} y={-FAR} width={p.main} height={2 * FAR} />
      )}
      <rect class="wall" x="0" y={-FAR} width={WALL} height={2 * FAR} />
      {area && <rect class="area" x={area[0]} y={area[1]} width={area[2]} height={area[3]} />}
      <rect class="chair" x={t1 - chair * 0.8} y={TOP + 20} width={chair * 0.62} height="40" rx="8" />
      {tables}
      {lane && <path class="arrow" d={`M${middle} ${height}v-44m-11 11l11-11l11 11`} />}
      {measure('wallc', WALL, TOP + 40, WALL + wall, TOP + 40, wall)}
      {measure('side', t1 + 2 * MODULE, TOP + 40, t2, TOP + 40, side)}
      {measure('seat', t1 + MODULE, bottom + chair, t1 + MODULE, bottom + chair + seat, seat)}
      {measure('chair', t2 + 72, bottom, t2 + 72, bottom + chair, chair)}
      {lane && measure('main', after, below - chair, t3, below - chair, p.main)}
    </svg>
  );
}
