// Sul telefono le tabelle .stack diventano schede: ogni cella mostra il
// titolo della sua colonna, preso dalla prima riga.
export function watchStackLabels(root = document) {
  const label = () => {
    for (const c of root.querySelectorAll('.stack td:not([data-l])')) {
      let i = 0;
      let p = c;
      while ((p = p.previousElementSibling)) i += p.colSpan;
      c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || '';
    }
  };
  new MutationObserver(label).observe(root, { childList: true, subtree: true });
  label();
}
