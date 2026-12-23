// Lucide icons; only the ones imported here end up in the page.
import alert from 'lucide-static/icons/circle-alert.svg';
import info from 'lucide-static/icons/info.svg';
import chevronDown from 'lucide-static/icons/chevron-down.svg';
import layoutGrid from 'lucide-static/icons/layout-grid.svg';
import clock from 'lucide-static/icons/clock-3.svg';
import ellipsis from 'lucide-static/icons/ellipsis.svg';
import map from 'lucide-static/icons/map.svg';
import notebook from 'lucide-static/icons/notebook-text.svg';
import printer from 'lucide-static/icons/printer.svg';
import plus from 'lucide-static/icons/plus.svg';
import square from 'lucide-static/icons/square-dashed.svg';
import undo from 'lucide-static/icons/undo-2.svg';
import x from 'lucide-static/icons/x.svg';
import check from 'lucide-static/icons/check.svg';
import chevronLeft from 'lucide-static/icons/chevron-left.svg';
import flip from 'lucide-static/icons/flip-horizontal-2.svg';
import lock from 'lucide-static/icons/lock.svg';
import minus from 'lucide-static/icons/minus.svg';
import rotate from 'lucide-static/icons/rotate-cw.svg';
import trash from 'lucide-static/icons/trash-2.svg';
import users from 'lucide-static/icons/users.svg';

/** Not in Lucide: two sides of a road and its dashed middle. */
const road =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 3 3.5 21M15.5 3l5 18M12 4v2.6M12 10.4v3.2M12 17.6V21"/></svg>';

const ICONS = {
  'circle-alert': alert,
  info,
  road,
  'chevron-down': chevronDown,
  'layout-grid': layoutGrid,
  check: check,
  'chevron-left': chevronLeft,
  'flip-horizontal-2': flip,
  lock: lock,
  minus: minus,
  'rotate-cw': rotate,
  'trash-2': trash,
  users: users,

  'clock-3': clock,
  ellipsis,
  map,
  'notebook-text': notebook,
  printer,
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
