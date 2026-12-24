// The only modal of the app: it asks before something that cannot be undone.
import { render } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';

function Confirm({ title, text, content, action, main, onAnswer }) {
  const dialog = useRef(null);
  useLayoutEffect(() => dialog.current.showModal(), []);
  return (
    // Escape closes it without a return value.
    <dialog
      class="confirm"
      aria-label={title}
      ref={dialog}
      onClose={() => onAnswer(dialog.current.returnValue === 'yes')}
    >
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      {content}
      {/* The main action takes its color from the rule of the server form. */}
      <form method="dialog" class={main ? 'server-form' : undefined}>
        <button autofocus>Annulla</button>
        <button value="yes" class={main ? 'primary' : 'act'}>
          {action}
        </button>
      </form>
    </dialog>
  );
}

/** The question on screen: there is one at a time. */
let shown = null;

/**
 * Resolves to true for the action, false for "Annulla" or Escape. main: the
 * action destroys nothing, and has the color of the main action. content: more
 * than a text, drawn above the buttons. A question asked while another is open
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
