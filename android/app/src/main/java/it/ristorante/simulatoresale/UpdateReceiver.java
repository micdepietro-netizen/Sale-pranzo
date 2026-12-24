package it.ristorante.simulatoresale;

import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;

/** What Android says of the installation, and the start of the app once replaced. */
public final class UpdateReceiver extends BroadcastReceiver {
  @Override
  public void onReceive(Context context, Intent intent) {
    if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) {
      reopen(context);
    } else if (Updater.STATUS_ACTION.equals(intent.getAction())) {
      installation(context, intent);
    }
  }

  private void installation(Context context, Intent intent) {
    int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
    if (status == PackageInstaller.STATUS_SUCCESS) {
      Updater.status.cancel();
    } else if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
      Intent confirm = confirmation(intent);
      if (confirm == null) {
        Updater.status.fail(UpdateRules.failure(PackageInstaller.STATUS_FAILURE));
        return;
      }
      Updater.status.to(UpdateStatus.State.CONFIRM);
      try {
        context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
      } catch (ActivityNotFoundException e) {
        Updater.status.fail(UpdateRules.failure(PackageInstaller.STATUS_FAILURE));
      }
    } else {
      Updater.prefs(context).edit().remove("reopen").apply();
      Updater.status.fail(UpdateRules.failure(status));
    }
  }

  @SuppressWarnings("deprecation") // The typed getter exists only from Android 13.
  private static Intent confirmation(Intent intent) {
    return Build.VERSION.SDK_INT >= 33
        ? intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class)
        : intent.getParcelableExtra(Intent.EXTRA_INTENT);
  }

  /** Only after an update started here. Android 10 and later may not let it open. */
  private static void reopen(Context context) {
    if (!Updater.prefs(context).getBoolean("reopen", false)) return;
    Updater.prefs(context).edit().remove("reopen").apply();
    Intent start = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
    if (start != null) context.startActivity(start.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
  }
}
