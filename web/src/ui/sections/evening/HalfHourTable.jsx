// The share of busy tables of each room, and the people, every 30 minutes.
import { useLayoutEffect, useRef } from 'preact/hooks';
import { ROOMS } from '../../../plan/rooms.js';
import { Icon } from '../../controls/Icon.jsx';

const TITLE = 'Tabella ogni 30 minuti';

export function HalfHourTable({ rows, onBack }) {
  const back = useRef(null);
  useLayoutEffect(() => back.current.focus({ preventScroll: true }), []);
  // A timed evening has no queue.
  const queue = rows.some((row) => row.waiting !== undefined);
  return (
    <div class="half-hours" onKeyDown={(e) => e.key === 'Escape' && (e.preventDefault(), onBack())}>
      <header>
        <button type="button" class="round" aria-label="Indietro" ref={back} onClick={onBack}>
          <Icon name="chevron-left" />
        </button>
        <h2>{TITLE}</h2>
      </header>
      <table aria-label={TITLE}>
        <thead>
          <tr>
            <th scope="col">Ora</th>
            {ROOMS.map((r) => (
              <th key={r.k} scope="col">
                {r.name}
              </th>
            ))}
            <th scope="col">Persone sedute</th>
            {queue && <th scope="col">In attesa</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.time}>
              <th scope="row">{row.time}</th>
              {row.rooms.map((share, i) => (
                <td key={i}>{share}</td>
              ))}
              <td>{row.seated}</td>
              {queue && <td>{row.waiting}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
