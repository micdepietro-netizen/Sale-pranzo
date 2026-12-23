package it.ristorante.simulatoresale;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class ScreenTest {
  @Test
  void aPhoneEitherWayUp() {
    // 411 x 914 dp
    assertFalse(Screen.tablet(1080, 2400, 2.625f));
    assertFalse(Screen.tablet(2400, 1080, 2.625f));
  }

  @Test
  void aWholeTabletEitherWayUp() {
    // 800 x 1280 dp
    assertTrue(Screen.tablet(1600, 2560, 2f));
    assertTrue(Screen.tablet(2560, 1600, 2f));
  }

  @Test
  void aLetterboxedTabletIsStillATablet() {
    // The window held upright after asking for landscape is about 800 x 500 dp:
    // judged by it, the tablet would be a phone. The display has not changed.
    assertFalse(Screen.tablet(1600, 1000, 2f));
    assertTrue(Screen.tablet(1600, 2560, 2f));
  }

  @Test
  void aFoldableChangesWhenItOpens() {
    assertFalse(Screen.tablet(1140, 2316, 3f)); // 380 dp closed
    assertTrue(Screen.tablet(2100, 2316, 3f)); // 700 dp open
  }

  @Test
  void sixHundredIsATablet() {
    assertTrue(Screen.tablet(1200, 1920, 2f));
    assertFalse(Screen.tablet(1199, 1920, 2f));
  }
}
