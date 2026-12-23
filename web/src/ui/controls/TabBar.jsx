// The bottom bar with the four sections.
import { section } from '../view.js';
import { useGlass } from './glass.js';
import { Icon } from './Icon.jsx';

export function TabBar({ sections }) {
  const glass = useGlass();
  return (
    <div class="glass tabbar" role="tablist" aria-label="Sezioni" ref={glass}>
      {sections.map(({ id, name, icon }) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={'tab-' + id}
          aria-controls={'section-' + id}
          aria-selected={section.value === id ? 'true' : 'false'}
          onClick={() => (section.value = id)}
        >
          <Icon name={icon} />
          <span>{name}</span>
        </button>
      ))}
    </div>
  );
}
