package it.ristorante.simulatoresale;

/**
 * Whether the settings page is the one on screen, and whether it is the one the
 * app last asked for. The two differ while a page is loading.
 */
final class ShownPage {
  private boolean shown;
  private boolean wanted;

  void load(boolean settings) {
    wanted = settings;
  }

  /** The new page has replaced the old one on screen. */
  void committed(boolean settings) {
    shown = settings;
  }

  /** The activity was recreated with this page. */
  void restored(boolean settings) {
    shown = settings;
    wanted = settings;
  }

  boolean settingsShown() {
    return shown;
  }

  boolean settingsWanted() {
    return wanted;
  }

  /** While the app is on its way somewhere else, back is not for the settings. */
  boolean backIsForSettings() {
    return shown && wanted;
  }
}
