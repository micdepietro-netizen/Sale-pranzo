// The arrow of an inner page: the way back.
import { useGlass } from './glass.js';
import { Icon } from './Icon.jsx';

/** button: ref of the button, for a page that moves the focus to it. */
export function Back({ onClick, button }) {
  const glass = useGlass();
  return (
    <div class="glass back" ref={glass}>
      <button type="button" aria-label="Indietro" onClick={onClick} ref={button}>
        <Icon name="chevron-left" />
      </button>
    </div>
  );
}
