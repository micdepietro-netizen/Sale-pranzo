// Vista «Serata nel tempo»: pianta all'ora scelta, numeri, grafico e barre.
import { decimal, esc, hhmm } from '../../core/format.js';
import { ROOMS } from '../../plan/rooms.js';
import { simulate, summary } from '../../sim/evening.js';
import { $, rectAttrs as rc } from '../dom.js';
import { ctx } from '../context.js';
import { PLAN_VIEWBOX, buildingSvg } from '../draw/building.js';
import { chairSvg, labelPosition } from '../draw/tables.js';
import { save } from '../storage.js';

/** Ricalcola la serata con la pianta attuale. */
export function runSimulation() {
  ctx.SIM = simulate(ctx.S.tables, ctx.A, ctx.S.res, ctx.S.sim);
  if (ctx.tNow < ctx.SIM.open || ctx.tNow > ctx.SIM.close) ctx.tNow = Math.min(ctx.SIM.close, ctx.SIM.open + 60);
  if (ctx.tab === 'sim') renderEvening();
}

function drawBusyPlan() {
  const { S, A, SIM, tNow } = ctx;
  let s =
    buildingSvg('h2', S.p.doors) +
    (S.zones || [])
      .map((z) => `<rect ${rc(z)} style="fill:none;stroke:var(--muted)" stroke-width="4" stroke-dasharray="16 10"/>`)
      .join('');
  const g = A.g;
  S.tables.forEach((t, i) => {
    g[i].ch.forEach((z) => (s += chairSvg(z)));
    let fill = 'var(--floor)';
    let lab = null;
    if (SIM) {
      const u = SIM.use[i]?.find((u) => tNow >= u.s && tNow < u.e + SIM.reset);
      if (u && tNow < u.e) {
        fill = `var(--r${g[i].r})`;
        lab = `${u.p} · ${S.res[u.k]?.n || ''}`;
      } else if (u) {
        fill = 'var(--hat)';
        lab = 'riassetto';
      }
    }
    const { cx, cy, rot, big } = labelPosition(t);
    const size = t.k > 2 ? 26 : t.k > 1 ? 20 : 24;
    const color = fill.startsWith('var(--r') ? '#111' : 'var(--ink)';
    const text = lab ? (big ? lab : lab.split(' ')[0]) : g[i].id;
    s +=
      g[i].m.map((m) => `<rect ${rc(m)} style="fill:${fill};stroke:var(--wall)" stroke-width="3"/>`).join('') +
      `<text x="${cx}" y="${cy + 9}" text-anchor="middle" font-size="${size}" font-weight="700" style="fill:${color}"${rot}>${esc(text)}</text>`;
  });
  const svg = $('plan2');
  svg.setAttribute('viewBox', PLAN_VIEWBOX);
  svg.innerHTML = s;
}

const chart = () => $('occ');

function drawChart() {
  const { SIM, tNow } = ctx;
  if (!SIM || ctx.tab !== 'sim') return;
  const svg = chart();
  const w = svg.clientWidth || 600;
  const h = 260;
  const ml = 40;
  const mr = 12;
  const mt = 12;
  const mb = 28;
  const iw = w - ml - mr;
  const ih = h - mt - mb;
  const n = SIM.occ[0].length;
  const X = (i) => ml + (i / Math.max(1, n - 1)) * iw;
  const Y = (v) => mt + ih - (v / 100) * ih;
  let s = '';
  [0, 25, 50, 75, 100].forEach(
    (v) =>
      (s += `<line x1="${ml}" x2="${w - mr}" y1="${Y(v)}" y2="${Y(v)}" style="stroke:var(--line)"/><text x="${ml - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="12" style="fill:var(--muted)">${v}%</text>`),
  );
  for (let m = Math.ceil(SIM.open / 60) * 60; m <= SIM.close; m += 60) {
    s += `<text x="${X(m - SIM.open)}" y="${h - 8}" text-anchor="middle" font-size="12" style="fill:var(--muted)">${hhmm(m)}</text>`;
  }
  SIM.occ.forEach((a, k) => {
    if (!SIM.nT[k]) return;
    const d = a.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join('');
    s += `<path d="${d}" fill="none" style="stroke:var(--r${k})" stroke-width="2" stroke-linejoin="round"/>`;
  });
  const xn = X(tNow - SIM.open);
  s += `<line x1="${xn}" x2="${xn}" y1="${mt}" y2="${mt + ih}" style="stroke:var(--ink)" stroke-dasharray="3 3"/><line id="xh" class="hide" y1="${mt}" y2="${mt + ih}" style="stroke:var(--muted)"/>`;
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.innerHTML = s;
  svg._m = { ml, iw, n, X };
  $('legend').innerHTML = ROOMS.map(
    (R, k) => `<span><i style="background:var(--r${k})"></i>${R.name} (${SIM.nT[k]} tavoli)</span>`,
  ).join('');
  let tb =
    '<thead><tr><th>Ora</th>' +
    ROOMS.map((R) => `<th>${R.name}</th>`).join('') +
    '<th>Persone sedute</th><th>In attesa</th></tr></thead><tbody>';
  for (let m = SIM.open; m <= SIM.close; m += 30) {
    const i = m - SIM.open;
    tb += `<tr><td>${hhmm(m)}</td>${SIM.occ.map((a) => `<td>${Math.round(a[i])}%</td>`).join('')}<td>${SIM.cov[i]}</td><td>${SIM.waitL[i]}</td></tr>`;
  }
  $('occTable').innerHTML = tb + '</tbody>';
}

function drawBars() {
  const { S, A, SIM, tNow } = ctx;
  const span = Math.max(1, SIM.close - SIM.open);
  const P = (m) => (((m - SIM.open) / span) * 100).toFixed(2) + '%';
  let s = '<div class="gr"><span></span><div class="ticks">';
  for (let m = Math.ceil(SIM.open / 60) * 60; m <= SIM.close; m += 60)
    s += `<span style="left:${P(m)}">${hhmm(m)}</span>`;
  s += '</div></div>';
  const idx = S.tables
    .map((_, i) => i)
    .sort((a, b) => A.g[a].r - A.g[b].r || +A.g[a].id.slice(1) - +A.g[b].id.slice(1));
  idx.forEach((i) => {
    const g = A.g[i];
    if (g.r < 0) return;
    const bars = SIM.use[i]
      .map((u) => {
        const name = esc(S.res[u.k]?.n || '');
        return `<div class="bar" style="left:${P(u.s)};width:${P(SIM.open + u.e - u.s)};background:var(--r${g.r})" title="${name} · ${u.p} persone · ${hhmm(u.s)}–${hhmm(u.e)}">${u.p} · ${name}</div>`;
      })
      .join('');
    s += `<div class="gr"><span>${g.id} · ${g.n}</span><div class="tr">${bars}<div class="now" style="left:${P(tNow)}"></div></div></div>`;
  });
  $('gantt').innerHTML = s;
}

export function renderEvening() {
  const { S, A, SIM, tNow } = ctx;
  if (!SIM) return;
  const slider = $('tslider');
  slider.min = SIM.open;
  slider.max = SIM.close;
  slider.step = 5;
  slider.value = tNow;
  $('clock').textContent = hhmm(tNow);
  const seats = A.g.reduce((a, x) => a + x.n, 0);
  const sum = summary(SIM, S.res, seats);
  $('stats').innerHTML = [
    [`${sum.served} / ${S.res.length}`, 'gruppi serviti'],
    [sum.peopleServed, 'persone servite'],
    [`${sum.lost} · ${sum.peopleLost} p.`, 'gruppi persi · persone'],
    [`${Math.round(sum.avgWait)} min`, 'attesa media'],
    [sum.peak ? `${sum.peak} alle ${hhmm(sum.peakAt)}` : '0', 'picco di persone sedute'],
    [sum.turnover == null ? '–' : decimal(sum.turnover, 2), 'rotazione (servite / posti)'],
  ]
    .map(([b, t], i) => `<div><b${i === 2 && sum.lost ? ' class="lost"' : ''}>${b}</b><span>${t}</span></div>`)
    .join('');
  drawBusyPlan();
  drawChart();
  drawBars();
  const i = tNow - SIM.open;
  const seated = SIM.cov[i] || 0;
  const waiting = SIM.waitL[i] || 0;
  $('nowtxt').textContent =
    `Alle ${hhmm(tNow)}: ${seated} persone sedute${waiting ? `, ${waiting} in attesa` : ''}. Tavoli colorati = occupati, grigi = in riassetto.`;
}

export function showTab(t) {
  ctx.tab = t;
  $('tab-layout').setAttribute('aria-selected', t === 'layout');
  $('tab-sim').setAttribute('aria-selected', t === 'sim');
  $('v-layout').classList.toggle('hide', t !== 'layout');
  $('v-sim').classList.toggle('hide', t !== 'sim');
  if (t === 'sim') renderEvening();
  save();
}

function bindChart() {
  const svg = chart();
  new ResizeObserver(() => drawChart()).observe(svg);
  const indexAt = (e) => {
    const m = svg._m;
    const r = svg.getBoundingClientRect();
    return Math.max(0, Math.min(m.n - 1, Math.round(((e.clientX - r.left - m.ml) / m.iw) * (m.n - 1))));
  };
  svg.addEventListener('pointermove', (e) => {
    const m = svg._m;
    const SIM = ctx.SIM;
    if (!m || !SIM) return;
    const r = svg.getBoundingClientRect();
    const x = e.clientX - r.left;
    const i = indexAt(e);
    const xh = svg.querySelector('#xh');
    xh.classList.remove('hide');
    xh.setAttribute('x1', m.X(i));
    xh.setAttribute('x2', m.X(i));
    const tip = $('tip');
    tip.classList.remove('hide');
    tip.innerHTML =
      `<b>${hhmm(SIM.open + i)}</b>` +
      ROOMS.map((R, k) =>
        SIM.nT[k] ? `<div><i style="background:var(--r${k})"></i>${R.name}: ${Math.round(SIM.occ[k][i])}%</div>` : '',
      ).join('') +
      `<div>${SIM.cov[i]} persone sedute${SIM.waitL[i] ? `, ${SIM.waitL[i]} in attesa` : ''}</div>`;
    tip.style.left = Math.min(r.width - tip.offsetWidth, Math.max(0, x + 14)) + 'px';
    tip.style.top = '10px';
  });
  svg.addEventListener('pointerleave', () => {
    $('tip').classList.add('hide');
    svg.querySelector('#xh')?.classList.add('hide');
  });
  svg.addEventListener('click', (e) => {
    if (!svg._m) return;
    ctx.tNow = ctx.SIM.open + indexAt(e);
    renderEvening();
  });
}

export function bindEvening() {
  bindChart();
  ['open', 'last', 'close', 'reset', 'wait'].forEach(
    (k) =>
      ($('s-' + k).onchange = (e) => {
        ctx.S.sim[k] = e.target.value;
        runSimulation();
        save();
      }),
  );
  $('s-order').onchange = (e) => {
    ctx.S.sim.order = e.target.value;
    runSimulation();
    save();
  };
  $('tslider').oninput = (e) => {
    ctx.tNow = +e.target.value;
    renderEvening();
  };
  let timer = null;
  const stop = () => {
    clearInterval(timer);
    timer = null;
    $('play').textContent = '▶';
    $('play').setAttribute('aria-label', 'Avvia animazione');
  };
  $('play').onclick = () => {
    if (timer) {
      stop();
      return;
    }
    if (ctx.tNow >= ctx.SIM.close) ctx.tNow = ctx.SIM.open;
    $('play').textContent = '❚❚';
    $('play').setAttribute('aria-label', 'Pausa');
    const slow = matchMedia('(prefers-reduced-motion:reduce)').matches;
    timer = setInterval(
      () => {
        ctx.tNow += 5;
        if (ctx.tNow >= ctx.SIM.close) {
          ctx.tNow = ctx.SIM.close;
          stop();
        }
        renderEvening();
      },
      slow ? 600 : 220,
    );
  };
  $('tab-layout').onclick = () => showTab('layout');
  $('tab-sim').onclick = () => showTab('sim');
}
