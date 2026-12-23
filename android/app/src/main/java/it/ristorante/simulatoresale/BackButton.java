package it.ristorante.simulatoresale;

/**
 * What the back button does, which answer of the page still counts, and when a
 * press may leave the app. No Android dependency, so it is tested with plain
 * tests.
 */
final class BackButton {
  enum Step { STAY, LEAVE_SETTINGS, PREVIOUS_PAGE, TO_BACKGROUND }

  /**
   * How long after the warning a second press leaves the app: the time a short
   * toast stays on screen, so both end together.
   */
  private static final long CONFIRM_MS = 2000;

  private int last;
  private boolean waiting;
  private boolean warned;
  private long warnedAt;

  /**
   * The settings page goes to the simulator, or back as a browser would. The
   * simulator stays open only if the page said it went back itself.
   *
   * @param pageAnswer what window.appBack returned, as JSON; "null" from a page
   *     without it, null when it did not answer in time
   */
  static Step step(boolean settingsOpen, boolean configComplete, boolean canGoBack, String pageAnswer) {
    if (!settingsOpen) return "true".equals(pageAnswer) ? Step.STAY : Step.TO_BACKGROUND;
    if (configComplete) return Step.LEAVE_SETTINGS;
    return canGoBack ? Step.PREVIOUS_PAGE : Step.TO_BACKGROUND;
  }

  /**
   * For a press that would leave the app. True if it follows a warning closely
   * enough; otherwise the caller warns, and the wait starts again.
   *
   * @param pressedAt when the button was pressed, in milliseconds
   * @param now when the warning would show: later than the press if the page
   *     did not answer it in time
   */
  boolean confirmExit(long pressedAt, long now) {
    // Spent by leaving: the app stays alive, and may be reopened at once.
    boolean confirmed = warned && pressedAt - warnedAt <= CONFIRM_MS;
    warned = !confirmed;
    warnedAt = now;
    return confirmed;
  }

  /** A press did something else than leaving: the next one warns again. */
  void handled() {
    warned = false;
  }

  /** A new question for the page: its number, or 0 while one is still waiting. */
  int ask() {
    if (waiting) return 0;
    waiting = true;
    return ++last;
  }

  /** True only for the first answer, or timeout, of the question that is waiting. */
  boolean take(int question) {
    if (!waiting || question != last) return false;
    waiting = false;
    return true;
  }

  /** The page is being left: its answer no longer matters. */
  void forget() {
    waiting = false;
  }
}
