// Lucide icons; only the ones imported here end up in the page.
import bell from 'lucide-static/icons/concierge-bell.svg';
import info from 'lucide-static/icons/info.svg';
import clock from 'lucide-static/icons/clock-3.svg';
import ellipsis from 'lucide-static/icons/ellipsis.svg';
import map from 'lucide-static/icons/map.svg';
import notebook from 'lucide-static/icons/notebook-text.svg';
import pause from 'lucide-static/icons/pause.svg';
import play from 'lucide-static/icons/play.svg';
import printer from 'lucide-static/icons/printer.svg';
import plus from 'lucide-static/icons/plus.svg';
import square from 'lucide-static/icons/square-dashed.svg';
import undo from 'lucide-static/icons/undo-2.svg';
import logIn from 'lucide-static/icons/log-in.svg';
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
import flipVertical from 'lucide-static/icons/flip-vertical-2.svg';
import lock from 'lucide-static/icons/lock.svg';
import minus from 'lucide-static/icons/minus.svg';
import rotateBack from 'lucide-static/icons/rotate-ccw.svg';
import rotate from 'lucide-static/icons/rotate-cw.svg';
import trash from 'lucide-static/icons/trash-2.svg';
import users from 'lucide-static/icons/users.svg';
import sort from 'lucide-static/icons/arrow-up-down.svg';
import chevronDown from 'lucide-static/icons/chevron-down.svg';
import paste from 'lucide-static/icons/clipboard-paste.svg';
import copy from 'lucide-static/icons/copy.svg';
import grid from 'lucide-static/icons/layout-grid.svg';
import scan from 'lucide-static/icons/scan.svg';
import shuffle from 'lucide-static/icons/shuffle.svg';
import arrowRight from 'lucide-static/icons/arrow-right.svg';
import alert from 'lucide-static/icons/triangle-alert.svg';

/** Not in Lucide: two sides of a road and its dashed middle. */
const road =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 3 3.5 21M15.5 3l5 18M12 4v2.6M12 10.4v3.2M12 17.6V21"/></svg>';

const ICONS = {
  'concierge-bell': bell,
  bookmark,
  'calendar-days': calendar,
  'chevron-right': chevronRight,
  ruler,
  'file-text': fileText,
  'arrow-up-down': sort,
  info,
  road,
  'chevron-down': chevronDown,
  'clipboard-paste': paste,
  copy,
  'layout-grid': grid,
  scan,
  shuffle,
  'arrow-right': arrowRight,
  check: check,
  'triangle-alert': alert,
  'chevron-left': chevronLeft,
  'flip-horizontal-2': flip,
  'flip-vertical-2': flipVertical,
  lock: lock,
  minus: minus,
  'rotate-ccw': rotateBack,
  'rotate-cw': rotate,
  'trash-2': trash,
  users: users,
  pause,
  play,
  'clock-3': clock,
  ellipsis,
  map,
  'notebook-text': notebook,
  printer,
  plus,
  'square-dashed': square,
  'undo-2': undo,
  'log-in': logIn,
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
