package it.ristorante.simulatoresale;

/**
 * What the back button does, and which answer of the page still counts. No
 * Android dependency, so it is tested with plain tests.
 */
final class BackButton {
  enum Step { STAY, LEAVE_SETTINGS, PREVIOUS_PAGE, CLOSE }

  private int last;
  private boolean waiting;

  /**
   * The settings page goes to the simulator, or back as a browser would. The
   * simulator stays open only if the page said it went back itself.
   *
   * @param pageAnswer what window.appBack returned, as JSON; "null" from a page
   *     without it, null when it did not answer in time
   */
  static Step step(boolean settingsOpen, boolean configComplete, boolean canGoBack, String pageAnswer) {
    if (!settingsOpen) return "true".equals(pageAnswer) ? Step.STAY : Step.CLOSE;
    if (configComplete) return Step.LEAVE_SETTINGS;
    return canGoBack ? Step.PREVIOUS_PAGE : Step.CLOSE;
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
