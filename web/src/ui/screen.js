// Follows the size and the orientation of the screen.
import { upright, wide } from './view.js';

export function watchScreen() {
  const tabletView = matchMedia('(min-width: 1000px) and (min-height: 600px)');
  const touch = matchMedia('(pointer: coarse)');
  const portrait = matchMedia('(orientation: portrait)');
  // The screen, not the window: the on-screen keyboard shrinks the window.
  const isPortrait = () => screen.orientation?.type.startsWith('portrait') ?? portrait.matches;
  const update = () => {
    wide.value = tabletView.matches;
    upright.value = touch.matches && Math.min(screen.width, screen.height) >= 600 && isPortrait();
  };
  tabletView.addEventListener('change', update);
  screen.orientation?.addEventListener('change', update);
  addEventListener('resize', update);
  update();
}
