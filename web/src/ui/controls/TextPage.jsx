// A full page with a text to read, copy, or change and load back.
import { useRef, useState } from 'preact/hooks';
import { Back } from './Back.jsx';
import { usePageFocus } from './pageFocus.js';

/**
 * onLoad(text), if there, may return (or resolve to) the error to show; when
 * the text is good the caller closes the page. onClose is the way back.
 * onWrite(text) is told what is written, to be kept if the section is left.
 * beside: the list that opened the page stays in sight, so there is no arrow.
 */
export function TextPage({ title, text, onWrite, onLoad, onClose, busy, beside }) {
  const page = useRef(null);
  const area = useRef(null);
  const start = useRef(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  usePageFocus(page, start);

  const changed = () => {
    setError('');
    setCopied(false);
  };
  const write = () => {
    changed();
    onWrite?.(area.current.value);
  };
  const copy = async () => {
    changed();
    try {
      await navigator.clipboard.writeText(area.current.value);
      setCopied(true);
    } catch {
      area.current.select();
      setError('Appunti non disponibili: il testo è selezionato, copialo a mano.');
    }
  };
  const load = async () => setError((await onLoad(area.current.value)) ?? '');
  const onKeyDown = (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    onClose();
  };

  return (
    <div class="text-page" role="dialog" aria-label={title} onKeyDown={onKeyDown} ref={page}>
      <header>
        {!beside && <Back onClick={onClose} button={start} />}
        {/* Without the arrow the title takes the focus, which Escape needs in the page. */}
        <h2 tabIndex={beside ? -1 : undefined} ref={beside ? start : undefined}>
          {title}
        </h2>
      </header>
      <textarea aria-label={title} spellcheck={false} defaultValue={text} onInput={write} ref={area} />
      <p class="text-error" role="alert">
        {error}
      </p>
      <div class="text-actions">
        <button type="button" class="second" onClick={copy}>
          {copied ? 'Copiato' : 'Copia'}
        </button>
        {onLoad && (
          <button type="button" class="pri" onClick={load} disabled={busy}>
            Carica dal testo
          </button>
        )}
      </div>
    </div>
  );
}
