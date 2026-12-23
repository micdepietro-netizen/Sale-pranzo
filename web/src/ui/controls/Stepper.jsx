// Less and more around a value. Without onLess or onMore that side is at its
// limit. children replace the text on screen, which is then only announced.
import { Icon } from './Icon.jsx';

export function Stepper({ label, text, onLess, onMore, children }) {
  const button = (name, icon, onClick) => (
    <button type="button" class="round" aria-label={name} title={name} disabled={!onClick} onClick={onClick}>
      <Icon name={icon} />
    </button>
  );
  return (
    <div class="stepper" role="group" aria-label={label}>
      {button('Togli un modulo', 'minus', onLess)}
      {children}
      <b class={children ? 'sr-only' : undefined} aria-live="polite">
        {text}
      </b>
      {button('Aggiungi un modulo', 'plus', onMore)}
    </div>
  );
}
