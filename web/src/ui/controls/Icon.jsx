// Lucide icons; only the ones imported here end up in the page.
import clock from 'lucide-static/icons/clock-3.svg';
import ellipsis from 'lucide-static/icons/ellipsis.svg';
import map from 'lucide-static/icons/map.svg';
import notebook from 'lucide-static/icons/notebook-text.svg';
import plus from 'lucide-static/icons/plus.svg';
import square from 'lucide-static/icons/square-dashed.svg';
import undo from 'lucide-static/icons/undo-2.svg';
import logOut from 'lucide-static/icons/log-out.svg';
import refreshCw from 'lucide-static/icons/refresh-cw.svg';
import server from 'lucide-static/icons/server.svg';
import x from 'lucide-static/icons/x.svg';
import bookmark from 'lucide-static/icons/bookmark.svg';
import calendar from 'lucide-static/icons/calendar-days.svg';
import chevronRight from 'lucide-static/icons/chevron-right.svg';
import fileText from 'lucide-static/icons/file-text.svg';
import ruler from 'lucide-static/icons/ruler.svg';
import check from 'lucide-static/icons/check.svg';
import chevronLeft from 'lucide-static/icons/chevron-left.svg';
import flip from 'lucide-static/icons/flip-horizontal-2.svg';
import lock from 'lucide-static/icons/lock.svg';
import minus from 'lucide-static/icons/minus.svg';
import rotate from 'lucide-static/icons/rotate-cw.svg';
import trash from 'lucide-static/icons/trash-2.svg';
import users from 'lucide-static/icons/users.svg';

const ICONS = {
  bookmark,
  'calendar-days': calendar,
  'chevron-right': chevronRight,
  ruler,
  'file-text': fileText,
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
  plus,
  'square-dashed': square,
  'undo-2': undo,
  'log-out': logOut,
  'refresh-cw': refreshCw,
  server,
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
