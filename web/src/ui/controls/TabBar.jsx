// The bottom bar with the five sections.
import { section, sheet } from '../view.js';
import { useGlass } from './glass.js';
import { Icon } from './Icon.jsx';

export function TabBar({ sections }) {
  const glass = useGlass();
  const onKeyDown = (event) => {
    const at = sections.findIndex(({ id }) => id === section.value);
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: sections.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = (to + sections.length) % sections.length;
    section.value = sections[next].id;
    glass.current.children[next].focus();
  };
  return (
    <div class="glass tabbar" role="tablist" aria-label="Sezioni" ref={glass} onKeyDown={onKeyDown} inert={sheet.value}>
      {sections.map(({ id, name, icon }) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={'tab-' + id}
          aria-controls={'section-' + id}
          aria-selected={section.value === id ? 'true' : 'false'}
          tabIndex={section.value === id ? 0 : -1}
          onClick={() => (section.value = id)}
        >
          <Icon name={icon} />
          <span>{name}</span>
        </button>
      ))}
    </div>
  );
}
