// One choice among a few, all in sight: a group of radios.
import { Icon } from './Icon.jsx';

/** options are [value, text, icon?]; icon is a name of Icon or an element. */
export function Segmented({ label, options, value, onChange }) {
  const onKeyDown = (event) => {
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const radios = event.currentTarget.children;
    // From the radio that has the key, which the next render may not show yet.
    const next = ([...radios].indexOf(event.target) + step + options.length) % options.length;
    radios[next].focus();
    onChange(options[next][0]);
  };
  return (
    <div class="segmented" role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
      {options.map(([v, text, icon]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={v === value ? 'true' : 'false'}
          tabIndex={v === value ? 0 : -1}
          onClick={() => v !== value && onChange(v)}
        >
          {typeof icon === 'string' ? <Icon name={icon} /> : icon}
          {text}
        </button>
      ))}
    </div>
  );
}
