package it.ristorante.simulatoresale;

import java.util.Locale;

/** How far the update is, as the page reads it. Used from several threads. */
final class UpdateStatus {
  enum State { IDLE, DOWNLOADING, CHECKING, PERMISSION, INSTALLING, CONFIRM, FAILED }

  private State state = State.IDLE;
  private int percent;
  private String message = "";

  /** Begins an update, unless one is already going on. */
  synchronized boolean start() {
    if (state != State.IDLE && state != State.FAILED) return false;
    set(State.DOWNLOADING, "");
    return true;
  }

  /** total is negative when the server did not say it. */
  synchronized void progress(long done, long total) {
    percent = total > 0 ? (int) Math.min(100, done * 100 / total) : 0;
  }

  synchronized void to(State next) {
    set(next, "");
  }

  synchronized void fail(String why) {
    set(State.FAILED, why);
  }

  synchronized void cancel() {
    set(State.IDLE, "");
  }

  synchronized State state() {
    return state;
  }

  private void set(State next, String why) {
    state = next;
    message = why;
    percent = 0;
  }

  synchronized String toJson() {
    return "{\"state\":" + Config.quote(state.name().toLowerCase(Locale.ROOT)) + ",\"percent\":" + percent
        + ",\"message\":" + Config.quote(message) + "}";
  }
}
