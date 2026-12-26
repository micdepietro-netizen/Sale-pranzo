// A sentence that breaks with no number or time alone on its line. The words
// stay as they are written, with their plain spaces.
import { unbroken } from '../../core/format.js';

export function Glued({ text }) {
  return (
    <span>
      {unbroken(text).map((part, i) =>
        i % 2 ? (
          <span key={i} class="unbroken">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </span>
  );
}
