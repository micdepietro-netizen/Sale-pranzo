package it.ristorante.simulatoresale;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class PageDeathsTest {
  private final PageDeaths deaths = new PageDeaths();

  @Test
  void theThirdDeathWithinAMinuteStopsTheReloading() {
    assertTrue(deaths.reload(1_000));
    assertTrue(deaths.reload(2_000));
    assertFalse(deaths.reload(60_999));
  }

  @Test
  void deathsFurtherApartAreReloadedForEver() {
    for (long at = 0; at < 600_000; at += 30_001) assertTrue(deaths.reload(at), "at " + at);
  }

  @Test
  void onlyTheLastMinuteCounts() {
    assertTrue(deaths.reload(0));
    assertTrue(deaths.reload(50_000));
    assertTrue(deaths.reload(70_000), "the first one is more than a minute old");
    assertFalse(deaths.reload(80_000));
  }

  @Test
  void afterRiprovaTheCountStartsAgain() {
    for (int i = 0; i < 3; i++) deaths.reload(i);
    deaths.reset();
    assertTrue(deaths.reload(10));
    assertTrue(deaths.reload(11));
    assertFalse(deaths.reload(12));
  }
}
