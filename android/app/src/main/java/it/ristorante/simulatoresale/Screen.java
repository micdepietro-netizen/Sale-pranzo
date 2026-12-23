package it.ristorante.simulatoresale;

/**
 * Phone or tablet, judged by the physical display. The size of the activity's
 * window must not be used: a manufacturer may letterbox an activity on a large
 * screen instead of turning it, and a tablet would then look like a phone.
 *
 * <p>For the same reason the density is the device's own, not the current one:
 * the panel's pixels do not change when the person lowers the resolution or the
 * display size, but the current density does.
 */
final class Screen {
  /** From this smallest width on, the screen is a tablet. */
  private static final int TABLET_DP = 600;

  static boolean tablet(int widthPx, int heightPx, int densityDpi) {
    // 160 dpi is one pixel per dp.
    return Math.min(widthPx, heightPx) * 160 >= TABLET_DP * densityDpi;
  }
}
