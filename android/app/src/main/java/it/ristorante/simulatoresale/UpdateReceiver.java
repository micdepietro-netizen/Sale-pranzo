package it.ristorante.simulatoresale;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;

/** What Android says of the installation; once replaced, an attempt to start the app again. */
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
    int id = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1);
    if (status == PackageInstaller.STATUS_SUCCESS) {
      Updater.flow.succeeded(id);
    } else if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
      Intent confirm = confirmation(intent);
      if (confirm == null) {
        Updater.flow.failed(id, UpdateRules.failure(PackageInstaller.STATUS_FAILURE));
        return;
      }
      UpdateFlow.Confirm next = Updater.flow.pending(id);
      if (next == UpdateFlow.Confirm.IGNORE) return;
      Updater.confirmation = confirm;
      Activity screen = Updater.screen.get();
      if (next == UpdateFlow.Confirm.OPEN && screen != null) openConfirmation(screen);
    } else if (Updater.flow.failed(id, UpdateRules.failure(status))) {
      Updater.prefs(context).edit().remove("reopen").apply();
    }
  }

  /**
   * From the activity and in its task, so that the confirmation stays on top of
   * the app until it is answered.
   */
  static void openConfirmation(Activity activity) {
    try {
      activity.startActivity(Updater.confirmation);
    } catch (ActivityNotFoundException e) {
      Updater.status.fail(UpdateRules.failure(PackageInstaller.STATUS_FAILURE));
    }
  }

  @SuppressWarnings("deprecation") // The typed getter exists only from Android 13.
  private static Intent confirmation(Intent intent) {
    return Build.VERSION.SDK_INT >= 33
        ? intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class)
        : intent.getParcelableExtra(Intent.EXTRA_INTENT);
  }

  /**
   * Only after an update started here. Android 10 and later block this start from
   * the background, and the person reopens the app, as the page says.
   */
  private static void reopen(Context context) {
    if (!Updater.prefs(context).getBoolean("reopen", false)) return;
    Updater.prefs(context).edit().remove("reopen").apply();
    Intent start = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
    if (start != null) context.startActivity(start.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
  }
}
