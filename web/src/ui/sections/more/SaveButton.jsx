// "Salva", which says "Salvata" for a moment.
import { useEffect, useState } from 'preact/hooks';
import { saveAs } from './evenings.js';

export function SaveButton({ name, ...rest }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(false), 1500);
    return () => clearTimeout(timer);
  }, [done]);
  const onClick = async (event) => {
    event.preventDefault();
    if (await saveAs(name)) setDone(true);
  };
  return (
    <button {...rest} onClick={onClick}>
      {done ? 'Salvata' : 'Salva'}
    </button>
  );
}
