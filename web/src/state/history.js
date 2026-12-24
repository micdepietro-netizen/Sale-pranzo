// Annulla: le ultime 60 versioni dei tavoli.

export class History {
  #stack = [];

  constructor(limit = 60) {
    this.limit = limit;
  }

  get empty() {
    return this.#stack.length === 0;
  }

  /** Ricorda i tavoli prima di una modifica (o il loro testo già pronto). */
  push(tables) {
    this.#stack.push({ step: typeof tables === 'string' ? tables : JSON.stringify(tables) });
    if (this.#stack.length > this.limit) this.#stack.shift();
  }

  /** Notes on the newest step the list of reservations that it left on screen. */
  keep(list) {
    this.#stack.at(-1).list = list;
  }

  /** The newest step and the list noted on it, without taking it out. */
  peek() {
    const top = this.#stack.at(-1);
    return top ? { step: JSON.parse(top.step), list: top.list } : null;
  }

  clear() {
    this.#stack = [];
  }

  /** Tavoli dell'ultima versione ricordata, o null. */
  pop() {
    const top = this.#stack.pop();
    return top ? JSON.parse(top.step) : null;
  }
}
