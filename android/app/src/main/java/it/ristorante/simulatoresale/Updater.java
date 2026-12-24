package it.ristorante.simulatoresale;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.util.HashSet;
import java.util.Set;

/**
 * Downloads the new version of this app, checks it and hands it to Android's
 * package installer, which checks the signature again before replacing the app.
 */
final class Updater {
  static final String STATUS_ACTION = "it.ristorante.simulatoresale.UPDATE_STATUS";
  /** Far above the size of this app. */
  private static final long MAX_BYTES = 100L * 1024 * 1024;
  private static final String FILE_START = "update-";

  /** One for the process: the activity and the receiver share it. */
  static final UpdateStatus status = new UpdateStatus();
  static final UpdateFlow flow = new UpdateFlow(status);
  /** The confirmation Android asked for, to open it again. */
  static Intent confirmation;
  /** The activity while it is on screen, which opens that confirmation. */
  static WeakReference<Activity> screen = new WeakReference<>(null);

  private Updater() {}

  static SharedPreferences prefs(Context context) {
    return context.getSharedPreferences("aggiornamento", Context.MODE_PRIVATE);
  }

  /** What an interrupted update may have left. */
  static void clean(Context context) {
    if (status.state() != UpdateStatus.State.IDLE) return;
    abandonAll(context);
    File[] left = context.getCacheDir().listFiles((dir, name) -> name.startsWith(FILE_START));
    if (left != null) {
      for (File file : left) file.delete();
    }
  }

  /** Gives up every session of this app: only one update at a time has a meaning. */
  private static void abandonAll(Context context) {
    flow.abandoned();
    PackageInstaller installer = context.getPackageManager().getPackageInstaller();
    for (PackageInstaller.SessionInfo session : installer.getMySessions()) {
      try {
        installer.abandonSession(session.getSessionId());
      } catch (SecurityException e) {
        // Gone meanwhile.
      }
    }
  }

  /** Downloads, checks and installs, on a thread of its own. status.start() has been called. */
  static void run(Context context, String url) {
    Context app = context.getApplicationContext();
    new Thread(() -> {
      // A name of its own: a run does not remove the file of another.
      File file = new File(app.getCacheDir(), FILE_START + System.nanoTime() + ".apk");
      try {
        abandonAll(app);
        new ApkDownload(MAX_BYTES).fetch(url, file, status::progress);
        status.to(UpdateStatus.State.CHECKING);
        String problem = check(app, file);
        if (problem != null) status.fail(problem);
        else install(app, file);
      } catch (ApkDownload.Failure e) {
        status.fail(e.getMessage());
      } catch (IOException e) {
        status.fail("Non riesco a preparare l’installazione: controlla lo spazio libero e riprova.");
      } catch (RuntimeException | PackageManager.NameNotFoundException e) {
        status.fail("Android non ha installato l’aggiornamento: riprova.");
      } finally {
        // The installer has its own copy by now.
        file.delete();
      }
    }).start();
  }

  @SuppressWarnings("deprecation") // The flags as an int and GET_SIGNATURES serve the older versions.
  private static String check(Context context, File file) throws PackageManager.NameNotFoundException {
    PackageManager pm = context.getPackageManager();
    int flags = PackageManager.GET_SIGNATURES;
    if (Build.VERSION.SDK_INT >= 28) flags |= PackageManager.GET_SIGNING_CERTIFICATES;
    PackageInfo own = pm.getPackageInfo(context.getPackageName(), flags);
    PackageInfo next = pm.getPackageArchiveInfo(file.getPath(), flags);
    return UpdateRules.problem(
        context.getPackageName(),
        version(own),
        signers(own),
        next == null ? null : next.packageName,
        next == null ? 0 : version(next),
        next == null ? Set.of() : signers(next));
  }

  @SuppressWarnings("deprecation") // versionCode is all there is before Android 9.
  private static long version(PackageInfo info) {
    return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
  }

  @SuppressWarnings("deprecation") // signatures is all there is before Android 9, also for some files after.
  private static Set<String> signers(PackageInfo info) {
    Signature[] found = info.signatures;
    if (Build.VERSION.SDK_INT >= 28 && info.signingInfo != null) found = info.signingInfo.getApkContentsSigners();
    Set<String> all = new HashSet<>();
    if (found != null) {
      for (Signature s : found) all.add(s.toCharsString());
    }
    return all;
  }

  @SuppressLint("ApplySharedPref") // Must be on disk before the process is killed.
  private static void install(Context context, File file) throws IOException {
    PackageInstaller installer = context.getPackageManager().getPackageInstaller();
    PackageInstaller.SessionParams params =
        new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
    // Android refuses the session if the file is another package.
    params.setAppPackageName(context.getPackageName());
    params.setSize(file.length());
    // Asked for, not guaranteed: Android may still want a confirmation.
    if (Build.VERSION.SDK_INT >= 31) {
      params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
    }
    int id = installer.createSession(params);
    boolean committed = false;
    try (PackageInstaller.Session session = installer.openSession(id)) {
      try (InputStream in = new FileInputStream(file);
          OutputStream out = session.openWrite("base.apk", 0, file.length())) {
        byte[] buffer = new byte[64 * 1024];
        for (int n = in.read(buffer); n >= 0; n = in.read(buffer)) out.write(buffer, 0, n);
        session.fsync(out);
      }
      Intent result = new Intent(context, UpdateReceiver.class).setAction(STATUS_ACTION);
      // The installer adds its answer to the intent, so it must be mutable.
      int flags = PendingIntent.FLAG_UPDATE_CURRENT;
      if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
      PendingIntent pending = PendingIntent.getBroadcast(context, id, result, flags);
      flow.committed(id);
      new Handler(Looper.getMainLooper()).postDelayed(flow.silentLateness(), UpdateFlow.ANSWER_MS);
      // Written at once: the process is killed while the app is replaced.
      prefs(context).edit().putBoolean("reopen", true).commit();
      session.commit(pending.getIntentSender());
      committed = true;
    } finally {
      if (!committed) installer.abandonSession(id);
    }
  }
}
