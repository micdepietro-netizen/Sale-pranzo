// "Salva", which says "Salvata" for a moment.
import { useEffect, useState } from 'preact/hooks';
import { busy } from '../../view.js';
import { saveAs } from './evenings.js';

export function SaveButton({ name, onSaved, ...rest }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(false), 1500);
    return () => clearTimeout(timer);
  }, [done]);
  const onClick = async (event) => {
    event.preventDefault();
    const saved = await saveAs(name);
    if (!saved) return;
    setDone(true);
    onSaved?.(saved);
  };
  return (
    <button {...rest} disabled={!!busy.value} onClick={onClick}>
      {done ? 'Salvata' : 'Salva'}
    </button>
  );
}
