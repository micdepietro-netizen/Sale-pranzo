package it.ristorante.simulatoresale;

/**
 * Whether the copy is opened to send what waits in it before the page of the
 * server. At most once for each activity: a copy that brought its process down
 * is not tried over and over.
 */
final class SendFirst {
  private boolean taken;

  boolean take(boolean waiting) {
    if (taken || !waiting) return false;
    taken = true;
    return true;
  }
}
