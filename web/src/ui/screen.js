// Follows the size and the orientation of the screen.
import { upright, wide } from './view.js';

export function watchScreen() {
  const roomy = matchMedia('(min-width: 1000px)');
  const tall = matchMedia('(min-height: 600px)');
  const touch = matchMedia('(pointer: coarse)');
  const portrait = matchMedia('(orientation: portrait)');
  // The screen, not the window: the on-screen keyboard shrinks the window.
  const isPortrait = () => screen.orientation?.type.startsWith('portrait') ?? portrait.matches;
  const update = () => {
    const sides = [screen.width, screen.height];
    // Some browsers keep width and height as they were when the device turns.
    const screenHeight = isPortrait() ? Math.max(...sides) : Math.min(...sides);
    wide.value = roomy.matches && (touch.matches ? screenHeight >= 600 : tall.matches);
    upright.value = touch.matches && Math.min(...sides) >= 600 && isPortrait();
  };
  for (const query of [roomy, tall, touch]) query.addEventListener('change', update);
  screen.orientation?.addEventListener('change', update);
  addEventListener('resize', update);
  update();
}
