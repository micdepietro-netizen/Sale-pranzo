// Less and more around a value, named by less and more. Without onLess or
// onMore that side is at its limit: the button ignores the press but stays
// enabled, so it keeps the keyboard focus. children replace the text on screen, which is then only announced.
import { Icon } from './Icon.jsx';

export function Stepper({ label, text, less, more, onLess, onMore, children }) {
  const button = (name, icon, onClick) => (
    <button
      type="button"
      class="round"
      aria-label={name}
      title={name}
      aria-disabled={onClick ? undefined : 'true'}
      onClick={onClick}
    >
      <Icon name={icon} />
    </button>
  );
  return (
    <div class="stepper" role="group" aria-label={label}>
      {button(less, 'minus', onLess)}
      {children}
      <b class={children ? 'sr-only' : undefined} aria-live="polite">
        {text}
      </b>
      {button(more, 'plus', onMore)}
    </div>
  );
}
