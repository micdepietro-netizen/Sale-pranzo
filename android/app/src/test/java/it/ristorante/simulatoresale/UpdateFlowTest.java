package it.ristorante.simulatoresale;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import it.ristorante.simulatoresale.UpdateFlow.Confirm;
import it.ristorante.simulatoresale.UpdateFlow.Return;
import it.ristorante.simulatoresale.UpdateStatus.State;
import org.junit.jupiter.api.Test;

class UpdateFlowTest {
  private final UpdateStatus status = new UpdateStatus();
  private final UpdateFlow flow = new UpdateFlow(status);

  private void commit(int session) {
    status.start();
    flow.committed(session);
  }

  private String json() {
    return status.toJson();
  }

  @Test
  void backFromTheConfirmationTheAppIsBeingInstalled() {
    flow.resumed();
    commit(7);
    assertEquals(Confirm.OPEN, flow.pending(7));
    flow.paused();
    assertEquals(Return.WAIT, flow.resumed());
    assertEquals(State.INSTALLING, status.state());
    flow.lateness().run();
    assertEquals(State.FAILED, status.state());
    assertFalse(json().contains("non è stata aggiornata"), "nothing is known for sure");
    assertTrue(UpdateFlow.ANSWER_MS >= 60_000);
  }

  @Test
  void theWaitOfAnOlderSessionSaysNothing() {
    commit(7);
    Runnable late = flow.lateness();
    status.fail("x");
    commit(8);
    late.run();
    assertEquals(State.INSTALLING, status.state());
  }

  @Test
  void aConfirmationThatArrivesAwayFromTheAppIsOpenedOnReturn() {
    commit(7);
    assertEquals(Confirm.KEEP, flow.pending(7));
    assertEquals(Return.OPEN_CONFIRM, flow.resumed());
    assertEquals(State.CONFIRM, status.state());
  }

  @Test
  void aConfirmationOnceShownIsNeverOpenedAgain() {
    flow.resumed();
    commit(7);
    flow.pending(7);
    // Screen off, a call, an installer that fills the screen: the app is stopped.
    flow.paused();
    assertEquals(Return.WAIT, flow.resumed());
    flow.paused();
    assertEquals(Return.WAIT, flow.resumed(), "every return waits");
  }

  /** As reproduced on a device: the window, screen off, screen on, then "Update". */
  @Test
  void answeredAfterTheScreenWasOffItIsNotAskedTwice() {
    flow.resumed();
    commit(7);
    assertEquals(Confirm.OPEN, flow.pending(7));
    flow.paused();
    // The app is stopped with the screen, and is not resumed while the window is over it.
    assertEquals(Return.WAIT, flow.resumed());
    assertEquals(State.INSTALLING, status.state());
    assertTrue(flow.succeeded(7));
  }

  @Test
  void aSilentInstallationDoesNotWaitForEver() {
    commit(7);
    flow.silentLateness().run();
    assertEquals(State.FAILED, status.state());
    // With a confirmation asked, the time counts from the answer only.
    commit(8);
    Runnable silent = flow.silentLateness();
    flow.resumed();
    flow.pending(8);
    flow.paused();
    flow.resumed();
    silent.run();
    assertEquals(State.INSTALLING, status.state());
  }

  @Test
  void theResultsOfOtherSessionsAreIgnored() {
    commit(8);
    assertEquals(Confirm.IGNORE, flow.pending(7));
    assertFalse(flow.failed(7, "no"));
    assertFalse(flow.succeeded(7));
    assertEquals(State.INSTALLING, status.state());
    assertTrue(flow.failed(8, "no"));
    assertEquals(State.FAILED, status.state());
    flow.abandoned();
    assertEquals(Confirm.IGNORE, flow.pending(8));
  }

  @Test
  void theCurrentSessionCanSucceed() {
    commit(8);
    assertTrue(flow.succeeded(8));
    assertEquals(State.IDLE, status.state());
  }

  @Test
  void thePermissionGivenStartsTheUpdate() {
    status.start();
    status.to(State.PERMISSION);
    assertTrue(flow.backFromSettings(true));
    assertTrue(status.start(), "nothing is in the way of the new start");
  }

  @Test
  void thePermissionRefusedIsSaid() {
    status.start();
    status.to(State.PERMISSION);
    assertFalse(flow.backFromSettings(false));
    assertTrue(json().contains("Permesso non dato"));
  }

  @Test
  void aRestartWhileAskingThePermissionStartsToo() {
    status.start();
    status.to(State.PERMISSION);
    assertTrue(flow.afterRestart(true));
    assertTrue(status.start());
    assertFalse(flow.afterRestart(false));
  }
}
