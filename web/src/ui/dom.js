// Piccoli aiuti per la pagina.

/** Elemento con quell'id. */
export const $ = (id) => document.getElementById(id);

/** Arrotonda allo scatto di 5 cm. */
export const snap5 = (v) => Math.round(v / 5) * 5;
