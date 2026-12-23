package it.ristorante.simulatoresale;

import static it.ristorante.simulatoresale.BackButton.Step.CLOSE;
import static it.ristorante.simulatoresale.BackButton.Step.LEAVE_SETTINGS;
import static it.ristorante.simulatoresale.BackButton.Step.PREVIOUS_PAGE;
import static it.ristorante.simulatoresale.BackButton.Step.STAY;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class BackButtonTest {
  /** The simulator is open: the page's answer decides, whatever the history says. */
  private static BackButton.Step onSimulator(String answer) {
    return BackButton.step(false, true, true, answer);
  }

  @Test
  void stayWhenThePageWentBack() {
    assertEquals(STAY, onSimulator("true"));
  }

  @Test
  void closeWhenThePageHasNothingToClose() {
    assertEquals(CLOSE, onSimulator("false"));
  }

  @Test
  void closeWithAnOldPage() {
    assertEquals(CLOSE, onSimulator("null"));
  }

  @Test
  void closeWhenNoAnswerInTime() {
    assertEquals(CLOSE, onSimulator(null));
  }

  @Test
  void settingsWithACompleteConfigurationGoToTheSimulator() {
    assertEquals(LEAVE_SETTINGS, BackButton.step(true, true, true, null));
    assertEquals(LEAVE_SETTINGS, BackButton.step(true, true, false, null));
  }

  @Test
  void settingsWithoutOneBehaveAsBefore() {
    assertEquals(PREVIOUS_PAGE, BackButton.step(true, false, true, null));
    assertEquals(CLOSE, BackButton.step(true, false, false, null));
  }

  @Test
  void aSecondPressWaitsForTheAnswer() {
    BackButton b = new BackButton();
    int first = b.ask();
    assertTrue(first > 0);
    assertEquals(0, b.ask());
    assertTrue(b.take(first));
    assertTrue(b.ask() > first);
  }

  @Test
  void onlyTheFirstOfAnswerAndTimeoutCounts() {
    BackButton b = new BackButton();
    int question = b.ask();
    assertTrue(b.take(question));
    assertFalse(b.take(question));
    int next = b.ask();
    assertFalse(b.take(question), "a late answer to the previous question");
    assertTrue(b.take(next));
  }

  @Test
  void anAnswerForAPageThatWasLeftIsDropped() {
    BackButton b = new BackButton();
    int question = b.ask();
    b.forget();
    assertFalse(b.take(question));
    assertTrue(b.ask() > 0);
  }
}
