package it.ristorante.simulatoresale;

import android.content.pm.PackageInstaller;
import java.util.Set;

/** Which downloaded file may be installed, and how a failure is said. */
final class UpdateRules {
  private UpdateRules() {}

  /** The test app never downloads nor installs: it keeps showing its own copy. */
  static boolean maySelfUpdate(boolean testCopy, String server) {
    return !testCopy && !server.isEmpty();
  }

  /**
   * Why the file must not be installed, or null if it may: it has to be this
   * app, newer, signed with the same certificates. packageName is null when the
   * file cannot be read as an app.
   */
  static String problem(
      String ownPackage,
      long ownVersion,
      Set<String> ownSigners,
      String packageName,
      long version,
      Set<String> signers) {
    if (packageName == null) return "Il file scaricato è rotto: riprova.";
    if (!packageName.equals(ownPackage)) return "Il file scaricato non è questa app: non lo installo.";
    if (ownSigners.isEmpty() || !ownSigners.equals(signers)) {
      return "Il file scaricato non è firmato con la chiave di questa app: non lo installo.";
    }
    if (version <= ownVersion) return "Il server non ha una versione più nuova di questa app.";
    return null;
  }

  /** The sentence for a status of the package installer. */
  static String failure(int status) {
    return switch (status) {
      case PackageInstaller.STATUS_FAILURE_STORAGE -> "Non c’è abbastanza spazio per installare l’aggiornamento.";
      case PackageInstaller.STATUS_FAILURE_ABORTED -> "Installazione annullata: l’app non è stata aggiornata.";
      case PackageInstaller.STATUS_FAILURE_INVALID -> "Il file scaricato è rotto: riprova.";
      case PackageInstaller.STATUS_FAILURE_BLOCKED -> "Android ha bloccato l’installazione.";
      default -> "Android non ha installato l’aggiornamento: riprova.";
    };
  }
}
