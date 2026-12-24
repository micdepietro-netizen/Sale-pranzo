package it.ristorante.simulatoresale;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class SendFirstTest {
  @Test
  void onlyWhenSomethingWaits() {
    SendFirst s = new SendFirst();
    assertFalse(s.take(false));
    assertTrue(s.take(true));
  }

  @Test
  void onceForTheActivity() {
    // A copy that brought its process down must not be tried over and over.
    SendFirst s = new SendFirst();
    assertTrue(s.take(true));
    assertFalse(s.take(true));
  }
}
