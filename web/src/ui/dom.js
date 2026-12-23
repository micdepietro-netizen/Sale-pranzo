// Piccoli aiuti per la pagina.

/** Elemento con quell'id. */
export const $ = (id) => document.getElementById(id);

/** Attributi SVG di un rettangolo. */
export const rectAttrs = (r) => `x="${r[0]}" y="${r[1]}" width="${r[2]}" height="${r[3]}"`;

/** Lascia respirare la pagina tra un calcolo e l'altro. */
export const pause = () => new Promise((r) => setTimeout(r, 0));

/** Arrotonda allo scatto di 5 cm. */
export const snap5 = (v) => Math.round(v / 5) * 5;
