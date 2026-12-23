package it.ristorante.simulatoresale;

/**
 * Phone or tablet, judged by the physical display. The size of the activity's
 * window must not be used: a manufacturer may letterbox an activity on a large
 * screen instead of turning it, and a tablet would then look like a phone.
 */
final class Screen {
  /** From this smallest width on, the screen is a tablet. */
  private static final int TABLET_DP = 600;

  static boolean tablet(int widthPx, int heightPx, float density) {
    return Math.min(widthPx, heightPx) / density >= TABLET_DP;
  }
}
