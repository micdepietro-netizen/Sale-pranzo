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
    this.#stack.push(typeof tables === 'string' ? tables : JSON.stringify(tables));
    if (this.#stack.length > this.limit) this.#stack.shift();
  }

  clear() {
    this.#stack = [];
  }

  /** Tavoli dell'ultima versione ricordata, o null. */
  pop() {
    const s = this.#stack.pop();
    return s === undefined ? null : JSON.parse(s);
  }
}
