// Lucide icons; only the ones imported here end up in the page.
import clock from 'lucide-static/icons/clock-3.svg';
import ellipsis from 'lucide-static/icons/ellipsis.svg';
import map from 'lucide-static/icons/map.svg';
import notebook from 'lucide-static/icons/notebook-text.svg';
import plus from 'lucide-static/icons/plus.svg';
import square from 'lucide-static/icons/square-dashed.svg';
import undo from 'lucide-static/icons/undo-2.svg';
import x from 'lucide-static/icons/x.svg';

const ICONS = {
  'clock-3': clock,
  ellipsis,
  map,
  'notebook-text': notebook,
  plus,
  'square-dashed': square,
  'undo-2': undo,
  x,
};

/** With a label the icon is an image with that name, otherwise it is decoration. */
export function Icon({ name, label }) {
  return (
    <span
      class="icon"
      role={label && 'img'}
      aria-label={label}
      aria-hidden={label ? undefined : 'true'}
      dangerouslySetInnerHTML={{ __html: ICONS[name] }}
    />
  );
}
