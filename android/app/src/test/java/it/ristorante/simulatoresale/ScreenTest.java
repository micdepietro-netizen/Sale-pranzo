package it.ristorante.simulatoresale;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

/** The density is the device's own, in dpi: not the one currently in use. */
class ScreenTest {
  @Test
  void aPhoneEitherWayUp() {
    // 411 x 914 dp
    assertFalse(Screen.tablet(1080, 2400, 420));
    assertFalse(Screen.tablet(2400, 1080, 420));
  }

  @Test
  void aHighResolutionPhone() {
    // 411 x 914 dp. Set to render at 1080 the current density drops to 420,
    // which would make it 549 dp, or over 600 with a small display size.
    assertFalse(Screen.tablet(1440, 3200, 560));
  }

  @Test
  void aWholeTabletEitherWayUp() {
    // 800 x 1280 dp
    assertTrue(Screen.tablet(1600, 2560, 320));
    assertTrue(Screen.tablet(2560, 1600, 320));
    assertTrue(Screen.tablet(1200, 1920, 240));
  }

  @Test
  void aLetterboxedTabletIsStillATablet() {
    // The window held upright after asking for landscape is about 800 x 500 dp:
    // judged by it, the tablet would be a phone. The display has not changed.
    assertFalse(Screen.tablet(1600, 1000, 320));
    assertTrue(Screen.tablet(1600, 2560, 320));
  }

  @Test
  void aFoldableChangesWhenItOpens() {
    assertFalse(Screen.tablet(1140, 2316, 480)); // 380 dp closed
    assertTrue(Screen.tablet(2100, 2316, 480)); // 700 dp open
  }

  @Test
  void sixHundredIsATablet() {
    assertTrue(Screen.tablet(1200, 1920, 320));
    assertFalse(Screen.tablet(1199, 1920, 320));
  }
}
