// A line of a list: it is a button when it does something.
import { Icon } from './Icon.jsx';

/** icon: a name, or a drawn sign. pressed: true or false for the lines of a list where
    one is the chosen one, with the check mark. */
export function Row({ icon, text, note, value, current, pressed, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick && 'button'}
      class="row"
      aria-current={current ? 'page' : undefined}
      aria-pressed={pressed}
      onClick={onClick}
    >
      {icon && (typeof icon === 'string' ? <Icon name={icon} /> : <span class="icon">{icon}</span>)}
      <span class="row-text">
        {text}
        {note && <small>{note}</small>}
      </span>
      {value && <span class="row-value">{value}</span>}
      {/* The others keep its place, so that the values stay aligned. */}
      {pressed !== undefined && (pressed ? <Icon name="check" /> : <span class="icon" />)}
    </Tag>
  );
}
