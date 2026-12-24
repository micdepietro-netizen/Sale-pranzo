package it.ristorante.simulatoresale;

import java.util.ArrayDeque;

/**
 * Whether a page whose process died is still worth loading again: not when it
 * keeps dying. No Android dependency, so it is tested with plain tests.
 */
final class PageDeaths {
  private static final int LIMIT = 3;
  private static final long WINDOW_MS = 60_000;

  private final ArrayDeque<Long> recent = new ArrayDeque<>();

  /** Notes a death at now, in milliseconds; false when it is one too many to reload. */
  boolean reload(long now) {
    while (!recent.isEmpty() && now - recent.peekFirst() >= WINDOW_MS) recent.removeFirst();
    recent.addLast(now);
    return recent.size() < LIMIT;
  }

  /** The person asked to try again: the count starts over. */
  void reset() {
    recent.clear();
  }
}
