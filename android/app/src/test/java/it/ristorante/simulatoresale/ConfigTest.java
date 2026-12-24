package it.ristorante.simulatoresale;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.security.SecureRandom;
import org.junit.jupiter.api.Test;

class ConfigTest {
  private static Config full() {
    return new Config(" Tablet sala ", " Anna ", " 100.64.0.5/ ", " 123456 ", "");
  }

  @Test
  void trimsAndCompletesTheAddress() {
    Config c = full();
    assertEquals("Tablet sala", c.device);
    assertEquals("Anna", c.name);
    assertEquals("http://100.64.0.5", c.server);
    assertEquals("123456", c.pin);
    assertEquals("http://100.64.0.5/app", c.appUrl());
  }

  @Test
  void normalizeServer() {
    assertEquals("", Config.normalizeServer(null));
    assertEquals("", Config.normalizeServer(" // "));
    assertEquals("https://sale.ts.net", Config.normalizeServer("https://sale.ts.net//"));
    assertEquals("HTTP://X", Config.normalizeServer("HTTP://X"));
    assertEquals("http://100.64.0.5:8080", Config.normalizeServer("100.64.0.5:8080"));
  }

  @Test
  void pinIsSixDigits() {
    assertTrue(Config.validPin("012345"));
    assertFalse(Config.validPin("12345"));
    assertFalse(Config.validPin("12345a"));
    assertFalse(Config.validPin(null));
  }

  @Test
  void completeNeedsEveryField() {
    assertTrue(full().complete());
    assertFalse(new Config("", "Anna", "h", "123456", "").complete());
    assertFalse(new Config("T", "", "h", "123456", "").complete());
    assertFalse(new Config("T", "Anna", "", "123456", "").complete());
    assertFalse(new Config("T", "Anna", "h", "12", "").complete());
    assertFalse(new Config(null, null, null, null, null).complete());
  }

  @Test
  void serverUrlsStayInTheApp() {
    Config c = full();
    assertTrue(c.isServerUrl("http://100.64.0.5/app"));
    assertTrue(c.isServerUrl("http://100.64.0.5"));
    assertFalse(c.isServerUrl("http://100.64.0.55/app"), "another host with the same start");
    assertFalse(c.isServerUrl("https://example.com"));
    assertFalse(c.isServerUrl(null));
    assertFalse(new Config("", "", "", "", "").isServerUrl("http://x"));
  }

  @Test
  void clientIdIsAddedOnce() {
    Config c = full().withClient(new SecureRandom());
    assertTrue(c.client.matches("[a-z0-9]{10}"));
    assertSame(c, c.withClient(new SecureRandom()));
  }

  @Test
  void jsonForThePage() {
    Config c = new Config("Tab \"1\"", "Ann\\a", "h", "123456", "x</script>\n\t\r\u0001\u2028");
    assertEquals(
        "{\"device\":\"Tab \\\"1\\\"\",\"name\":\"Ann\\\\a\",\"server\":\"http://h\",\"pin\":\"123456\","
            + "\"client\":\"x\\u003c/script>\\n\\t\\r\\u0001\\u2028\"}",
        c.toJson());
  }

  @Test
  void theTestAppOpensItsOwnPageEvenWithAServer() {
    Config c = new Config("Tablet", "Anna", "100.64.0.5", "123456", "");
    assertEquals("http://100.64.0.5/app", c.startPage(false, "file:///copy", false));
    assertEquals("file:///copy", c.startPage(true, "file:///copy", false));
    assertEquals("file:///copy", c.startPage(true, "file:///copy", true), "it never goes on to the server");
  }

  @Test
  void changesWaitingInTheCopyOpenItFirstToSendThem() {
    Config c = new Config("Tablet", "Anna", "100.64.0.5", "123456", "");
    assertEquals("file:///copy#send", c.startPage(false, "file:///copy", true));
  }
}
