package it.ristorante.simulatoresale;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class ShownPageTest {
  private static ShownPage onSettings() {
    ShownPage p = new ShownPage();
    p.load(true);
    p.committed(true);
    return p;
  }

  @Test
  void theShownPageChangesOnlyWhenTheNewOneCommits() {
    ShownPage p = onSettings();
    p.load(false);
    assertTrue(p.settingsShown());
    p.committed(false);
    assertFalse(p.settingsShown());
  }

  @Test
  void theWantedPageChangesAtOnce() {
    ShownPage p = onSettings();
    p.load(false);
    assertFalse(p.settingsWanted(), "the copy must still replace a simulator that does not arrive");
  }

  @Test
  void backOnSettingsBelongsToThem() {
    assertTrue(onSettings().backIsForSettings());
  }

  @Test
  void backWhileTheSimulatorIsLoadingIsNotForSettings() {
    // Otherwise every press would load the simulator again and never warn.
    ShownPage p = onSettings();
    p.load(false);
    assertFalse(p.backIsForSettings());
  }

  @Test
  void backWhileSettingsAreLoadingIsNotForThem() {
    ShownPage p = new ShownPage();
    p.load(true);
    assertFalse(p.backIsForSettings());
  }

  @Test
  void aRestoredSettingsPageIsShownAndWanted() {
    ShownPage p = new ShownPage();
    p.restored(true);
    assertTrue(p.backIsForSettings());
  }
}
