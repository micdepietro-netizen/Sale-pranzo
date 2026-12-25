// An on/off setting. Several of them stack in a "card". disabled: it cannot be
// used now, but keeps its place and its name.
export function Switch({ label, note, checked, disabled, onChange }) {
  return (
    <button
      type="button"
      class="row"
      role="switch"
      aria-checked={checked ? 'true' : 'false'}
      aria-disabled={disabled ? 'true' : undefined}
      onClick={() => !disabled && onChange(!checked)}
    >
      <span class="row-text">
        {label}
        {note && <small>{note}</small>}
      </span>
      <span class="knob" aria-hidden="true" />
    </button>
  );
}
