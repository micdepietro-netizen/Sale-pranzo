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
    flow.waited(7);
    assertEquals(State.FAILED, status.state());
    assertFalse(json().contains("non è stata aggiornata"), "nothing is known for sure");
    assertTrue(UpdateFlow.ANSWER_MS >= 60_000);
  }

  @Test
  void theWaitOfAnOlderSessionSaysNothing() {
    commit(8);
    flow.waited(7);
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
  void aConfirmationLeftBehindIsOpenedAgain() {
    flow.resumed();
    commit(7);
    flow.pending(7);
    flow.paused();
    flow.stopped();
    assertEquals(Return.OPEN_CONFIRM, flow.resumed());
    flow.paused();
    assertEquals(Return.WAIT, flow.resumed(), "answered this time");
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
