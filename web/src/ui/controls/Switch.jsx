// An on/off setting. Several of them stack in a "card".
export function Switch({ label, note, checked, onChange }) {
  return (
    <button
      type="button"
      class="row"
      role="switch"
      aria-checked={checked ? 'true' : 'false'}
      onClick={() => onChange(!checked)}
    >
      <span class="row-text">
        {label}
        {note && <small>{note}</small>}
      </span>
      <span class="knob" aria-hidden="true" />
    </button>
  );
}
