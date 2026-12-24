package it.ristorante.simulatoresale;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Downloads one file. No redirects: what arrives comes from the address asked,
 * or nothing does. No dependency on Android, so it is tested against a local
 * server.
 */
final class ApkDownload {
  /** A failure with the sentence to show. */
  static final class Failure extends Exception {
    private static final long serialVersionUID = 1L;

    Failure(String message) {
      super(message);
    }
  }

  interface Progress {
    void at(long done, long total);
  }

  private static final String LOST = "La connessione con il server si è interrotta: riprova.";
  private static final String NO_ROOM = "Non riesco a salvare il file: controlla lo spazio libero e riprova.";

  private final long maxBytes;

  ApkDownload(long maxBytes) {
    this.maxBytes = maxBytes;
  }

  /** Leaves the whole file in target, or nothing. */
  // Cached data that could be cleared is not counted: asking for room is the safe side.
  @SuppressWarnings("UsableSpace")
  void fetch(String url, File target, Progress progress) throws Failure {
    HttpURLConnection connection = null;
    boolean whole = false;
    try {
      connection = (HttpURLConnection) new URL(url).openConnection();
      connection.setInstanceFollowRedirects(false);
      connection.setUseCaches(false);
      connection.setConnectTimeout(15_000);
      connection.setReadTimeout(30_000);
      // As the server sends it, so that its length is the one of the file.
      connection.setRequestProperty("Accept-Encoding", "identity");
      int code = connection.getResponseCode();
      if (code != HttpURLConnection.HTTP_OK) {
        throw new Failure("Il server non dà il file dell’app (errore " + code + "): riprova più tardi.");
      }
      long total = connection.getContentLengthLong();
      if (total > maxBytes) throw tooLarge();
      // Twice: the installer makes its own copy.
      File folder = target.getParentFile();
      if (folder != null && folder.exists() && total > 0 && folder.getUsableSpace() < 2 * total) {
        throw new Failure("Non c’è abbastanza spazio per l’aggiornamento: libera spazio e riprova.");
      }
      try (InputStream in = connection.getInputStream()) {
        copy(in, target, total, progress);
      }
      whole = true;
    } catch (IOException e) {
      throw new Failure(LOST);
    } finally {
      if (connection != null) connection.disconnect();
      if (!whole) target.delete();
    }
  }

  private static Failure tooLarge() {
    return new Failure("Il file del server è troppo grande per essere questa app.");
  }

  /** An IOException thrown here is of the connection: writing has its own sentence. */
  private void copy(InputStream in, File target, long total, Progress progress) throws IOException, Failure {
    byte[] buffer = new byte[64 * 1024];
    long done = 0;
    try (OutputStream out = open(target)) {
      for (int n = in.read(buffer); n >= 0; n = in.read(buffer)) {
        done += n;
        if (done > maxBytes) throw tooLarge();
        write(out, buffer, n);
        progress.at(done, total);
      }
    }
    if (total >= 0 && done != total) throw new Failure(LOST);
  }

  private static OutputStream open(File target) throws Failure {
    try {
      return new FileOutputStream(target);
    } catch (IOException e) {
      throw new Failure(NO_ROOM);
    }
  }

  private static void write(OutputStream out, byte[] buffer, int n) throws Failure {
    try {
      out.write(buffer, 0, n);
    } catch (IOException e) {
      throw new Failure(NO_ROOM);
    }
  }
}
