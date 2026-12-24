// A line of a list: it is a button when it does something.
import { Icon } from './Icon.jsx';

/** pressed: true or false for the lines of a list where one is the chosen one. */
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
      {icon !== undefined && (icon ? <Icon name={icon} /> : <span class="icon" />)}
      <span class="row-text">
        {text}
        {note && <small>{note}</small>}
      </span>
      {value && <span class="row-value">{value}</span>}
    </Tag>
  );
}
