package it.ristorante.simulatoresale;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import android.content.pm.PackageInstaller;
import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class UpdateTest {
  private static final String OWN = "it.ristorante.simulatoresale";
  private static final Set<String> KEY = Set.of("aa");

  @TempDir Path dir;
  private ServerSocket server;

  @BeforeEach
  void listen() throws IOException {
    server = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"));
  }

  @AfterEach
  void stop() throws IOException {
    server.close();
  }

  private String url() {
    return "http://127.0.0.1:" + server.getLocalPort() + "/simulatore-sale.apk";
  }

  /**
   * Answers one request with status and body; declared is the length it
   * promises, negative for none. The test classpath has no HTTP server.
   */
  private void answer(int status, byte[] body, long declared) {
    ServerSocket listening = server;
    new Thread(() -> {
      try (Socket socket = listening.accept()) {
        BufferedReader in = new BufferedReader(
            new InputStreamReader(socket.getInputStream(), StandardCharsets.ISO_8859_1));
        for (String line = in.readLine(); line != null && !line.isEmpty(); line = in.readLine()) {
          // Only the end of the request matters.
        }
        StringBuilder head = new StringBuilder("HTTP/1.1 " + status + " x\r\nConnection: close\r\n");
        if (status == 302) head.append("Location: http://127.0.0.1:1/other.apk\r\n");
        if (declared >= 0) head.append("Content-Length: " + declared + "\r\n");
        OutputStream out = socket.getOutputStream();
        out.write(head.append("\r\n").toString().getBytes(StandardCharsets.ISO_8859_1));
        out.write(body);
        out.flush();
      } catch (IOException e) {
        // The download gave up first: the test looks at what it says.
      }
    }).start();
  }

  private File target() {
    return dir.resolve("update.apk").toFile();
  }

  private String failure(long maxBytes) {
    Exception e = assertThrows(
        ApkDownload.Failure.class,
        () -> new ApkDownload(maxBytes).fetch(url(), target(), (done, total) -> {}));
    assertFalse(target().exists(), "nothing is left behind");
    return e.getMessage();
  }

  @Test
  void theAddressIsTheConfiguredServerOnly() {
    assertEquals("http://100.64.0.5/simulatore-sale.apk", new Config("d", "n", " 100.64.0.5/ ", "123456", "").apkUrl());
    assertEquals("", new Config("d", "n", "", "123456", "").apkUrl());
  }

  @Test
  void theSameAppNewerAndSignedWithTheSameKeyIsAccepted() {
    assertNull(UpdateRules.problem(OWN, 30001, KEY, OWN, 30100, Set.of("aa")));
  }

  @Test
  void everyOtherFileIsRefused() {
    assertTrue(UpdateRules.problem(OWN, 2, KEY, null, 0, Set.of()).contains("rotto"));
    assertTrue(UpdateRules.problem(OWN, 2, KEY, OWN + ".prova", 3, KEY).contains("non è questa"));
    assertTrue(UpdateRules.problem(OWN, 2, KEY, OWN, 2, KEY).contains("più nuova"));
    assertTrue(UpdateRules.problem(OWN, 2, KEY, OWN, 1, KEY).contains("più nuova"));
    for (Set<String> other : List.of(Set.of("bb"), Set.of("aa", "bb"), Set.<String>of())) {
      assertTrue(UpdateRules.problem(OWN, 2, KEY, OWN, 3, other).contains("chiave"));
    }
    assertTrue(UpdateRules.problem(OWN, 2, Set.of(), OWN, 3, Set.of()).contains("chiave"));
  }

  @Test
  void theTrialAppNeverUpdatesItself() throws IOException {
    assertFalse(UpdateRules.maySelfUpdate(true, "http://100.64.0.5"));
    assertFalse(UpdateRules.maySelfUpdate(false, ""));
    assertTrue(UpdateRules.maySelfUpdate(false, "http://100.64.0.5"));
    // And were it to try, the real app is not the trial one.
    assertTrue(UpdateRules.problem(OWN + ".prova", 1, KEY, OWN, 2, KEY).contains("non è questa"));
    // Tests run in the folder of the module.
    String manifest = Files.readString(Path.of("src/debug/AndroidManifest.xml"));
    for (String permission : List.of("REQUEST_INSTALL_PACKAGES", "UPDATE_PACKAGES_WITHOUT_USER_ACTION")) {
      assertTrue(manifest.contains("android.permission." + permission + "\" tools:node=\"remove\""));
    }
    assertTrue(Files.readString(Path.of("src/debug/res/values/flags.xml")).contains("name=\"test_copy\">true<"));
  }

  @Test
  void androidFailuresAreSaidInWords() {
    assertTrue(UpdateRules.failure(PackageInstaller.STATUS_FAILURE_STORAGE).contains("spazio"));
    assertTrue(UpdateRules.failure(PackageInstaller.STATUS_FAILURE_ABORTED).contains("annullata"));
    assertTrue(UpdateRules.failure(PackageInstaller.STATUS_FAILURE_INVALID).contains("rotto"));
    assertTrue(UpdateRules.failure(PackageInstaller.STATUS_FAILURE_BLOCKED).contains("bloccato"));
    assertTrue(UpdateRules.failure(PackageInstaller.STATUS_FAILURE).contains("Android"));
  }

  @Test
  void theDownloadStates() {
    UpdateStatus s = new UpdateStatus();
    assertEquals("{\"state\":\"idle\",\"percent\":0,\"message\":\"\"}", s.toJson());
    assertTrue(s.start());
    assertFalse(s.start(), "one at a time");
    s.progress(42, 100);
    assertEquals("{\"state\":\"downloading\",\"percent\":42,\"message\":\"\"}", s.toJson());
    s.progress(5, -1);
    assertTrue(s.toJson().contains("\"percent\":0"), "unknown length");
    for (UpdateStatus.State state : List.of(
        UpdateStatus.State.CHECKING, UpdateStatus.State.PERMISSION, UpdateStatus.State.INSTALLING, UpdateStatus.State.CONFIRM)) {
      s.to(state);
      assertEquals(state, s.state());
      assertFalse(s.start());
    }
    s.fail("No \"spazio\"");
    assertEquals("{\"state\":\"failed\",\"percent\":0,\"message\":\"No \\\"spazio\\\"\"}", s.toJson());
    assertTrue(s.start(), "it can be tried again");
    s.cancel();
    assertEquals(UpdateStatus.State.IDLE, s.state());
  }

  @Test
  void theFileArrivesWholeWithItsProgress() throws Exception {
    byte[] body = new byte[200_000];
    body[199_999] = 7;
    answer(200, body, body.length);
    List<Long> seen = new ArrayList<>();
    new ApkDownload(1_000_000).fetch(url(), target(), (done, total) -> {
      assertEquals(body.length, total);
      seen.add(done);
    });
    assertArrayEquals(body, Files.readAllBytes(target().toPath()));
    assertEquals(body.length, seen.get(seen.size() - 1));
  }

  @Test
  void aMissingFileIsSaid() {
    answer(404, new byte[0], 0);
    assertTrue(failure(1000).contains("404"));
  }

  @Test
  void aRedirectIsNotFollowed() {
    answer(302, new byte[0], 0);
    assertTrue(failure(1000).contains("302"));
  }

  @Test
  void aTooLargeFileIsGivenUp() {
    answer(200, new byte[2000], -1);
    assertTrue(failure(1000).contains("troppo grande"));
  }

  @Test
  void aCutConnectionIsSaid() {
    answer(200, new byte[10], 5000);
    assertTrue(failure(10_000).contains("connessione"));
  }

  @Test
  void anUnreachableServerIsSaid() throws IOException {
    server.close();
    assertTrue(failure(1000).contains("connessione"));
  }

  @Test
  void aFullDiskIsSaid() throws IOException {
    Path full = Path.of("/dev/full");
    assumeTrue(Files.exists(full));
    // Through a link: what is removed after the failure is the link.
    Files.createSymbolicLink(target().toPath(), full);
    answer(200, new byte[10], 10);
    Exception e = assertThrows(
        ApkDownload.Failure.class, () -> new ApkDownload(1000).fetch(url(), target(), (done, total) -> {}));
    assertTrue(e.getMessage().contains("spazio"));
    assertFalse(Files.exists(target().toPath(), LinkOption.NOFOLLOW_LINKS));
    assertTrue(Files.exists(full));
  }
}
