// Copia profonda di dati semplici (numeri, testi, array, oggetti).
//
// Usa JSON e non structuredClone: in V8 gli array copiati da structuredClone
// hanno una rappresentazione interna più lenta, e i calcoli sulle zone e sui
// tavoli copiati diventano anche del 40% più lenti.
export function clone(value) {
  return JSON.parse(JSON.stringify(value));
}
