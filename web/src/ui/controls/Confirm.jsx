// The only modal of the app: it asks before something that cannot be undone, or tells a result.
import { render } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';

function Confirm({ title, text, content, action, danger, single, centered, onAnswer }) {
  const dialog = useRef(null);
  useLayoutEffect(() => dialog.current.showModal(), []);
  return (
    // Escape closes it without a return value.
    <dialog
      class={centered ? 'confirm centered' : 'confirm'}
      aria-label={title}
      ref={dialog}
      onClose={() => onAnswer(dialog.current.returnValue === 'yes')}
    >
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      {content}
      <form method="dialog">
        {!single && <button autofocus>Annulla</button>}
        <button value="yes" class={danger ? 'act' : 'primary'} autofocus={single}>
          {action}
        </button>
      </form>
    </dialog>
  );
}

/** The question on screen: there is one at a time. */
let shown = null;

/**
 * Resolves to true for the action, false for "Annulla" or Escape. danger: the
 * action makes something disappear, and is red; the others have the color of the main action. content: more
 * than a text, drawn above the buttons. single: only the action, to tell
 * something. centered: the title in the middle. A question asked while another is open
 * waits for its answer.
 */
export function ask(question) {
  if (shown) return shown.then(() => ask(question));
  shown = new Promise((resolve) => {
    const host = document.body.appendChild(document.createElement('div'));
    const onAnswer = (yes) => {
      render(null, host);
      host.remove();
      shown = null;
      resolve(yes);
    };
    render(<Confirm {...question} onAnswer={onAnswer} />, host);
  });
  return shown;
}
