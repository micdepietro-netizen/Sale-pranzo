// Follows the size and the orientation of the screen.
import { compact, narrow, upright, wide } from './view.js';

export function watchScreen() {
  const roomy = matchMedia('(min-width: 900px)');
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
    // Under these the full legend and chart would lie on the plan. A screen
    // has its bars too, about 50 px over the page.
    const short = touch.matches ? screenHeight < 750 : innerHeight < 700;
    compact.value = wide.value && (short || innerWidth < 1180);
    narrow.value = wide.value && innerWidth < 1000;
    upright.value = touch.matches && Math.min(...sides) >= 600 && isPortrait();
  };
  for (const query of [roomy, tall, touch]) query.addEventListener('change', update);
  screen.orientation?.addEventListener('change', update);
  addEventListener('resize', update);
  update();
}
