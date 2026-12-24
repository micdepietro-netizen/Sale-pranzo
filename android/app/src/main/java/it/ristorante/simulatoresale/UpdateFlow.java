package it.ristorante.simulatoresale;

/**
 * What the app decides on the permission, on Android's confirmation and on its
 * answers. No dependency on Android, so it is tested alone.
 */
final class UpdateFlow {
  /** How long an installation may take after the app is back, before it is said to be late. */
  static final long ANSWER_MS = 90_000;
  private static final int NONE = -1;

  /** What to do with a confirmation that Android asks for. */
  enum Confirm { IGNORE, OPEN, KEEP }

  /** What to do when the app is on screen again. */
  enum Return { NOTHING, OPEN_CONFIRM, WAIT }

  private final UpdateStatus status;
  private int session = NONE;
  private boolean onScreen;
  private boolean shown;
  private boolean asked;

  UpdateFlow(UpdateStatus status) {
    this.status = status;
  }

  synchronized int session() {
    return session;
  }

  /** The new session is the only one whose answers count. */
  synchronized void committed(int id) {
    session = id;
    shown = false;
    asked = false;
    status.to(UpdateStatus.State.INSTALLING);
  }

  /** The sessions of before are given up. */
  synchronized void abandoned() {
    session = NONE;
  }

  /** Android wants the person to confirm: a start from the background is blocked. */
  synchronized Confirm pending(int id) {
    if (id != session || id == NONE) return Confirm.IGNORE;
    status.to(UpdateStatus.State.CONFIRM);
    asked = true;
    shown = onScreen;
    return onScreen ? Confirm.OPEN : Confirm.KEEP;
  }

  synchronized boolean succeeded(int id) {
    if (id != session || id == NONE) return false;
    status.cancel();
    return true;
  }

  synchronized boolean failed(int id, String why) {
    if (id != session || id == NONE) return false;
    status.fail(why);
    return true;
  }

  synchronized void paused() {
    onScreen = false;
  }

  /**
   * Back on screen. A confirmation is opened by the app only if it never came to
   * the screen. Once shown, it stays on top of the app's own task: every return
   * waits, as what Android is doing is not known.
   */
  synchronized Return resumed() {
    onScreen = true;
    UpdateStatus.State state = status.state();
    if (state == UpdateStatus.State.CONFIRM) {
      if (!shown) {
        shown = true;
        return Return.OPEN_CONFIRM;
      }
      status.to(UpdateStatus.State.INSTALLING);
      return Return.WAIT;
    }
    return state == UpdateStatus.State.INSTALLING && shown ? Return.WAIT : Return.NOTHING;
  }

  /** To run when the time given to the installation of now has passed. */
  synchronized Runnable lateness() {
    int id = session;
    return () -> waited(id);
  }

  /**
   * The same limit for an installation that asks nothing, to start when the
   * session is committed. With a confirmation the time counts from the answer.
   */
  synchronized Runnable silentLateness() {
    int id = session;
    return () -> {
      synchronized (this) {
        if (!asked) waited(id);
      }
    };
  }

  private synchronized void waited(int id) {
    if (id == session && status.state() == UpdateStatus.State.INSTALLING) {
      status.fail("L’installazione non è ancora finita: se l’app non si chiude da sola, riprova.");
    }
  }

  /** Back from Android's settings. True to start the update now. */
  synchronized boolean backFromSettings(boolean mayInstall) {
    if (status.state() != UpdateStatus.State.PERMISSION) return false;
    if (!mayInstall) {
      status.fail("Permesso non dato: l’app non è stata aggiornata.");
      return false;
    }
    status.cancel();
    return true;
  }

  /** The app was started again while asking for the permission. True to start the update. */
  synchronized boolean afterRestart(boolean mayInstall) {
    if (mayInstall && status.state() == UpdateStatus.State.PERMISSION) status.cancel();
    return mayInstall;
  }
}
