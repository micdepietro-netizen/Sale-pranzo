// "Annulla": the last 60 steps, each a copy of what it brings back.

export class History {
  #stack = [];

  constructor(limit = 60) {
    this.limit = limit;
  }

  get empty() {
    return this.#stack.length === 0;
  }

  /** Remembers a step before a change, also given as its JSON text. */
  push(step) {
    this.#stack.push({ step: typeof step === 'string' ? step : JSON.stringify(step) });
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

  /** Takes out the newest step, or null. */
  pop() {
    const top = this.#stack.pop();
    return top ? JSON.parse(top.step) : null;
  }
}
