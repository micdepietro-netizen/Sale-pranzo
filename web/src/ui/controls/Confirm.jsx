// The only modal of the app: it asks before something that cannot be undone.
import { render } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';

function Confirm({ title, text, action, onAnswer }) {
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
      <form method="dialog">
        <button autofocus>Annulla</button>
        <button value="yes" class="act">
          {action}
        </button>
      </form>
    </dialog>
  );
}

/** Resolves to true for the action, false for "Annulla" or Escape. */
export function ask(question) {
  return new Promise((resolve) => {
    const host = document.body.appendChild(document.createElement('div'));
    const onAnswer = (yes) => {
      render(null, host);
      host.remove();
      resolve(yes);
    };
    render(<Confirm {...question} onAnswer={onAnswer} />, host);
  });
}
