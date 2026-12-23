package it.ristorante.simulatoresale;

import static it.ristorante.simulatoresale.BackButton.Step.TO_BACKGROUND;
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
  void toBackgroundWhenThePageHasNothingToClose() {
    assertEquals(TO_BACKGROUND, onSimulator("false"));
  }

  @Test
  void toBackgroundWithAnOldPage() {
    assertEquals(TO_BACKGROUND, onSimulator("null"));
  }

  @Test
  void toBackgroundWhenNoAnswerInTime() {
    assertEquals(TO_BACKGROUND, onSimulator(null));
  }

  @Test
  void settingsWithACompleteConfigurationGoToTheSimulator() {
    assertEquals(LEAVE_SETTINGS, BackButton.step(true, true, true, null));
    assertEquals(LEAVE_SETTINGS, BackButton.step(true, true, false, null));
  }

  @Test
  void settingsWithoutOneBehaveAsBefore() {
    assertEquals(PREVIOUS_PAGE, BackButton.step(true, false, true, null));
    assertEquals(TO_BACKGROUND, BackButton.step(true, false, false, null));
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

  @Test
  void theFirstPressThatWouldLeaveOnlyWarns() {
    assertFalse(new BackButton().confirmExit(10_000, 10_000));
  }

  @Test
  void aSecondPressWithinTwoSecondsLeaves() {
    BackButton b = new BackButton();
    assertFalse(b.confirmExit(10_000, 10_000));
    assertTrue(b.confirmExit(12_000, 12_000));
  }

  @Test
  void aSecondPressAfterTwoSecondsWarnsAgain() {
    BackButton b = new BackButton();
    assertFalse(b.confirmExit(10_000, 10_000));
    assertFalse(b.confirmExit(12_001, 12_001));
    assertTrue(b.confirmExit(13_000, 13_000));
  }

  @Test
  void aPressHandledInBetweenCancelsTheWait() {
    BackButton b = new BackButton();
    assertFalse(b.confirmExit(10_000, 10_000));
    b.handled();
    assertFalse(b.confirmExit(11_000, 11_000));
  }

  @Test
  void leavingAPageKeepsTheWarning() {
    BackButton b = new BackButton();
    assertFalse(b.confirmExit(10_000, 10_000));
    b.forget();
    assertTrue(b.confirmExit(11_000, 11_000));
  }

  @Test
  void afterLeavingTheNextPressWarnsAgain() {
    // The app stays alive in the background and may be reopened at once.
    BackButton b = new BackButton();
    assertFalse(b.confirmExit(10_000, 10_000));
    assertTrue(b.confirmExit(11_000, 11_000));
    assertFalse(b.confirmExit(12_000, 12_000));
  }

  @Test
  void theWaitLastsAsLongAsTheWarningIsOnScreen() {
    // A busy page: the warning shows only when the time to answer runs out.
    BackButton b = new BackButton();
    assertFalse(b.confirmExit(10_000, 10_500));
    assertTrue(b.confirmExit(12_500, 12_500));
  }
}
