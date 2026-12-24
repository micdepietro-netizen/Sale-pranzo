package it.ristorante.simulatoresale;

import java.security.SecureRandom;
import java.util.Locale;

/**
 * Collegamento al server: nome del dispositivo, nome della persona,
 * indirizzo del server e codice di accesso. Nessuna dipendenza da Android,
 * così si prova con test normali.
 */
public final class Config {
  public final String device;
  public final String name;
  public final String server;
  public final String pin;
  public final String client;

  public Config(String device, String name, String server, String pin, String client) {
    this.device = trim(device);
    this.name = trim(name);
    this.server = normalizeServer(server);
    this.pin = trim(pin);
    this.client = trim(client);
  }

  private static String trim(String s) {
    return s == null ? "" : s.trim();
  }

  /** Indirizzo completo: aggiunge http:// se manca e toglie le barre finali. */
  public static String normalizeServer(String address) {
    String a = trim(address);
    while (a.endsWith("/")) a = a.substring(0, a.length() - 1);
    if (a.isEmpty()) return "";
    String lower = a.toLowerCase(Locale.ROOT);
    return lower.startsWith("http://") || lower.startsWith("https://") ? a : "http://" + a;
  }

  /** Il codice è di 6 cifre. */
  public static boolean validPin(String pin) {
    return pin != null && pin.matches("\\d{6}");
  }

  /** Ci sono tutti i dati per collegarsi. */
  public boolean complete() {
    return !device.isEmpty() && !name.isEmpty() && !server.isEmpty() && validPin(pin);
  }

  /** La pagina del simulatore sul server. */
  public String appUrl() {
    return server + "/app";
  }

  /**
   * The test app opens the page it carries: the server still has the released
   * one. With changes waiting in the copy, that is opened first, told by the
   * fragment to send them and then go on to the server.
   */
  public String startPage(boolean testCopy, String copyPage, boolean sendFirst) {
    if (testCopy) return copyPage;
    return sendFirst ? copyPage + "#send" : appUrl();
  }

  /** Where the new version of the app is taken from: the configured server, nowhere else. */
  public String apkUrl() {
    return server.isEmpty() ? "" : server + "/simulatore-sale.apk";
  }

  /** L'indirizzo appartiene al server: la pagina può restare nell'app. */
  public boolean isServerUrl(String url) {
    return !server.isEmpty() && url != null && (url.equals(server) || url.startsWith(server + "/"));
  }

  /** Una copia con un identificativo del dispositivo, se ancora non c'è. */
  public Config withClient(SecureRandom random) {
    if (!client.isEmpty()) return this;
    String chars = "abcdefghijklmnopqrstuvwxyz0123456789";
    StringBuilder b = new StringBuilder();
    for (int i = 0; i < 10; i++) b.append(chars.charAt(random.nextInt(chars.length())));
    return new Config(device, name, server, pin, b.toString());
  }

  /** I dati come JSON, per la pagina. */
  public String toJson() {
    return "{\"device\":" + quote(device) + ",\"name\":" + quote(name) + ",\"server\":" + quote(server)
        + ",\"pin\":" + quote(pin) + ",\"client\":" + quote(client) + "}";
  }

  /** Testo JSON tra virgolette, con i caratteri speciali protetti. */
  public static String quote(String s) {
    StringBuilder b = new StringBuilder("\"");
    for (char c : s.toCharArray()) {
      switch (c) {
        case '"' -> b.append("\\\"");
        case '\\' -> b.append("\\\\");
        case '\n' -> b.append("\\n");
        case '\r' -> b.append("\\r");
        case '\t' -> b.append("\\t");
        default -> {
          if (c < 0x20 || c == '\u2028' || c == '\u2029' || c == '<') b.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
          else b.append(c);
        }
      }
    }
    return b.append('"').toString();
  }
}
