// A line of a list: it is a button when it does something.
import { Icon } from './Icon.jsx';

export function Row({ icon, text, note, value, current, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag type={onClick && 'button'} class="row" aria-current={current ? 'page' : undefined} onClick={onClick}>
      {icon !== undefined && (icon ? <Icon name={icon} /> : <span class="icon" />)}
      <span class="row-text">
        {text}
        {note && <small>{note}</small>}
      </span>
      {value && <span class="row-value">{value}</span>}
    </Tag>
  );
}
