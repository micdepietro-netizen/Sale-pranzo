// Immagine delle zone di passaggio: arancio con la corsia principale,
// grigio con il passaggio minimo.
import { H, N, W } from '../../core/grid.js';

export function passageImage(a) {
  if (!a || !a.main) return '';
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const x = cv.getContext('2d');
  const im = x.createImageData(W, H);
  for (let c = 0; c < N; c++) {
    if (a.main[c]) im.data.set([233, 164, 32, 80], c * 4);
    else if (a.acc[c]) im.data.set([150, 140, 135, 45], c * 4);
  }
  x.putImageData(im, 0, 0);
  return cv.toDataURL();
}
