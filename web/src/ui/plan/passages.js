// The passages of the road view, as one smoothed image of the building: yellow
// where the lane from the entrances fits, gray where the side passage fits.
import { signal } from '@preact/signals';
import { H, N, W } from '../../core/grid.js';

const WIDE = 1200;
const HIGH = 800;

/** Grows when the colors change with the theme of the device or of the page. */
export const theme = signal(0);
const changed = () => theme.value++;
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', changed);
new MutationObserver(changed).observe(document.documentElement, { attributeFilter: ['data-theme'] });

/** A canvas has no custom properties: the page resolves them. */
function colorOf(token) {
  const probe = document.body.appendChild(document.createElement('i'));
  probe.style.color = `var(${token})`;
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
}

const canvas = (width, height) => Object.assign(document.createElement('canvas'), { width, height });

/** Waits for a quiet moment, so that each step is a task of its own. */
const pause = () =>
  new Promise((done) =>
    window.requestIdleCallback ? requestIdleCallback(done, { timeout: 200 }) : setTimeout(done, 30),
  );

/** The cells that pass the test, with soft round edges, in one color. */
async function layer(test, color) {
  const cells = canvas(W, H);
  const context = cells.getContext('2d');
  const image = context.createImageData(W, H);
  for (let c = 0; c < N; c++) if (test(c)) image.data[c * 4 + 3] = 255;
  context.putImageData(image, 0, 0);
  await pause();

  const smooth = canvas(WIDE, HIGH);
  const paint = smooth.getContext('2d', { willReadFrequently: true });
  paint.filter = 'blur(5px)';
  paint.drawImage(cells, 0, 0, WIDE, HIGH);
  await pause();
  const blurred = paint.getImageData(0, 0, WIDE, HIGH);
  await pause();
  // A narrow ramp around half opacity gives a clean edge again.
  for (let a = 3; a < blurred.data.length; a += 4) blurred.data[a] = (blurred.data[a] / 255 - 0.42) * (255 / 0.16);
  paint.filter = 'none';
  paint.putImageData(blurred, 0, 0);
  paint.globalCompositeOperation = 'source-in';
  paint.fillStyle = color;
  paint.fillRect(0, 0, WIDE, HIGH);
  await pause();
  return smooth;
}

/** The PNG is encoded off the main thread. */
const dataUrl = (element) =>
  new Promise((done) =>
    element.toBlob((blob) => {
      const reader = new FileReader();
      reader.onload = () => done(reader.result);
      reader.readAsDataURL(blob);
    }),
  );

/**
 * The image of a full analysis, as a data URL, built in slices. null when
 * dropped() says, between two of them, that it is no longer wanted.
 */
export async function passageImage({ main, acc }, dropped) {
  const out = canvas(WIDE, HIGH);
  const paint = out.getContext('2d');
  const layers = [
    [(c) => main[c] || acc[c], colorOf('--road-side')],
    [(c) => main[c], colorOf('--road-lane')],
  ];
  for (const [test, color] of layers) {
    await pause();
    if (dropped()) return null;
    paint.drawImage(await layer(test, color), 0, 0);
  }
  await pause();
  return dropped() ? null : dataUrl(out);
}
