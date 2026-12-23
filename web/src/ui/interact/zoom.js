// Zoom delle piante, mantenendo al centro il punto che si stava guardando.
import { $ } from '../dom.js';

export const ZOOM_LEVELS = [1, 1.5, 2, 2.5, 3, 4];
const level = { plan: 0, plan2: 0 };

export function setZoom(id, lv) {
  const wrap = $('zw-' + id);
  const svg = $(id);
  const l = Math.max(0, Math.min(ZOOM_LEVELS.length - 1, lv));
  const cx = (wrap.scrollLeft + wrap.clientWidth / 2) / Math.max(1, wrap.scrollWidth);
  const cy = (wrap.scrollTop + wrap.clientHeight / 2) / Math.max(1, wrap.scrollHeight);
  level[id] = l;
  svg.style.width = ZOOM_LEVELS[l] * 100 + '%';
  $('zv-' + id).textContent = Math.round(ZOOM_LEVELS[l] * 100) + '%';
  wrap.scrollLeft = cx * wrap.scrollWidth - wrap.clientWidth / 2;
  wrap.scrollTop = cy * wrap.scrollHeight - wrap.clientHeight / 2;
}

export function bindZoom() {
  document.querySelectorAll('[data-zoom]').forEach(
    (b) =>
      (b.onclick = () => {
        const id = b.dataset.zoom;
        const d = +b.dataset.d;
        setZoom(id, d ? level[id] + d : 0);
      }),
  );
}
