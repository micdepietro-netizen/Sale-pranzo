package it.ristorante.simulatoresale;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.view.Display;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebBackForwardList;
import android.webkit.WebHistoryItem;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import java.lang.ref.WeakReference;
import java.security.SecureRandom;

/**
 * Il simulatore in una WebView.
 *
 * <p>Al primo avvio mostra la pagina di configurazione. Poi apre il simulatore
 * dal server, così è sempre l'ultima versione; se il server non risponde usa
 * la copia salvata nell'app.
 */
public class MainActivity extends ComponentActivity {
  static final String CONFIG_PAGE = "file:///android_asset/config.html";
  static final String COPY_PAGE = "file:///android_asset/index.html";
  /** Dopo quanto, se la pagina del server non arriva, si usa la copia. */
  static final long SERVER_TIMEOUT_MS = 12000;
  /** After this time without an answer, the press counts as one that would leave the app. */
  static final long BACK_TIMEOUT_MS = 500;
  private static final String SETTINGS_OPEN = "settingsOpen";
  /** Whether the copy holds changes not sent yet, as its page last said. */
  private static final String WAITING = "waiting";

  private final Handler main = new Handler(Looper.getMainLooper());
  private final Runnable serverTooSlow = this::useCopy;
  private final BackButton backButton = new BackButton();
  private Runnable noBackAnswer;
  private Toast exitWarning;
  private WebView web;
  private FrameLayout frame;
  private SharedPreferences prefs;
  private Config config;
  private final ShownPage page = new ShownPage();
  private final PageDeaths deaths = new PageDeaths();
  private View deadPage;
  private final SendFirst sendFirst = new SendFirst();
  /** Android's settings were opened to allow installing from this app. */
  private boolean askingPermission;
  /** Says that the installation is late, of the one waited for when posted. */
  private Runnable lateInstall = () -> {};

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    lockOrientation();
    prefs = getSharedPreferences("collegamento", MODE_PRIVATE);
    config = load();
    Updater.clean(this);
    // Android may have restarted the app when the permission was given.
    if (Updater.prefs(this).getBoolean("resume", false)) {
      Updater.prefs(this).edit().remove("resume").apply();
      if (Updater.flow.afterRestart(mayInstall())) startUpdate();
    }
    web = newWebView();
    frame = insideSystemBars(web);
    setContentView(frame);
    paint();
    getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
      @Override
      public void handleOnBackPressed() {
        back();
      }
    });
    WebBackForwardList restored = state == null ? null : web.restoreState(state);
    if (restored != null) {
      page.restored(state.getBoolean(SETTINGS_OPEN));
      WebHistoryItem current = restored.getCurrentItem();
      if (current != null && config.isServerUrl(current.getUrl())) awaitServer();
      return;
    }
    if (simulatorReady()) startSimulator();
    else openSettings();
  }

  /** The test app never downloads nor installs: it keeps showing its own copy. */
  private boolean canSelfUpdate() {
    return UpdateRules.maySelfUpdate(testCopy(), config.server);
  }

  private boolean mayInstall() {
    return Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls();
  }

  private void startUpdate() {
    if (!canSelfUpdate() || !Updater.status.start()) return;
    main.removeCallbacks(lateInstall);
    if (mayInstall()) Updater.run(this, config.apkUrl());
    else Updater.status.to(UpdateStatus.State.PERMISSION);
  }

  private void openInstallPermission() {
    if (Build.VERSION.SDK_INT < 26 || Updater.status.state() != UpdateStatus.State.PERMISSION) return;
    askingPermission = true;
    Updater.prefs(this).edit().putBoolean("resume", true).apply();
    try {
      startActivity(new Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
    } catch (android.content.ActivityNotFoundException e) {
      askingPermission = false;
      Updater.status.fail("Non riesco ad aprire le impostazioni di Android.");
    }
  }

  /** Back from Android's settings, or from its confirmation of the installation. */
  @Override
  protected void onResume() {
    super.onResume();
    Updater.screen = new WeakReference<>(this);
    UpdateFlow.Return next = Updater.flow.resumed();
    if (askingPermission) {
      askingPermission = false;
      Updater.prefs(this).edit().remove("resume").apply();
      if (Updater.flow.backFromSettings(mayInstall())) startUpdate();
    } else if (next == UpdateFlow.Return.OPEN_CONFIRM) {
      UpdateReceiver.openConfirmation(this);
    } else if (next == UpdateFlow.Return.WAIT) {
      main.removeCallbacks(lateInstall);
      lateInstall = Updater.flow.lateness();
      main.postDelayed(lateInstall, UpdateFlow.ANSWER_MS);
    }
  }

  @Override
  protected void onPause() {
    Updater.flow.paused();
    Updater.screen.clear();
    super.onPause();
  }

  /** The test app works without a server: it needs no settings to start. */
  private boolean simulatorReady() {
    return testCopy() || config.complete();
  }

  private boolean testCopy() {
    return getResources().getBoolean(R.bool.test_copy);
  }

  @SuppressLint("SetJavaScriptEnabled") // Il simulatore è una pagina web: senza JavaScript non funziona.
  private WebView newWebView() {
    WebView view = new WebView(this);
    WebSettings s = view.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(true);
    // The sizes are ours: larger letters in Android's settings do not change the page.
    s.setTextZoom(100);
    view.setWebViewClient(new Client());
    view.addJavascriptInterface(new Bridge(), "AndroidApp");
    // Or Android draws a line around the page once a key or a double tap focuses it.
    if (Build.VERSION.SDK_INT >= 26) view.setDefaultFocusHighlightEnabled(false);
    return view;
  }

  /**
   * The process that drew the page is gone, and its WebView cannot be used
   * again: a new one takes its place and loads the page that was wanted, unless
   * it keeps dying.
   */
  private void rebuildPage() {
    main.removeCallbacks(noBackAnswer);
    main.removeCallbacks(serverTooSlow);
    backButton.forget();
    frame.removeView(web);
    web.destroy();
    web = newWebView();
    frame.addView(web);
    paint();
    if (deaths.reload(SystemClock.elapsedRealtime())) openWanted();
    else showDeadPage();
  }

  private void openWanted() {
    if (page.settingsWanted() || !simulatorReady()) openSettings();
    else startSimulator();
  }

  /** Covers the new WebView, which has loaded nothing, until a page is opened. */
  private void showDeadPage() {
    closeDeadPage();
    deadPage = DeadPage.create(this, () -> {
      deaths.reset();
      openWanted();
    });
    frame.addView(deadPage);
  }

  private void closeDeadPage() {
    frame.removeView(deadPage);
    deadPage = null;
  }

  /**
   * Keeps the page clear of the status bar, the navigation bar, the camera
   * cutout and the keyboard. From Android 15 the system always draws the app
   * behind them. A WebView ignores its own padding, so a frame around it has it.
   */
  private FrameLayout insideSystemBars(WebView page) {
    FrameLayout frame = new FrameLayout(this);
    frame.addView(page);
    ViewCompat.setOnApplyWindowInsetsListener(frame, (v, insets) -> {
      Insets i = insets.getInsets(
          WindowInsetsCompat.Type.systemBars()
              | WindowInsetsCompat.Type.displayCutout()
              | WindowInsetsCompat.Type.ime());
      v.setPadding(i.left, i.top, i.right, i.bottom);
      return WindowInsetsCompat.CONSUMED;
    });
    return frame;
  }

  /**
   * Frame, window, page background and system bars take the ground color of the
   * page, light by day and dark by night, with icons that stand out on it.
   */
  @SuppressWarnings("deprecation") // The bar colors are set this way before Android 15.
  private void paint() {
    // From the same resources as the colors: dark only from Android 10, where
    // the page can be told to be dark too.
    boolean night = getResources().getBoolean(R.bool.night);
    int ground = getColor(R.color.ground);
    Window window = getWindow();
    window.setBackgroundDrawable(new ColorDrawable(ground));
    frame.setBackgroundColor(ground);
    web.setBackgroundColor(ground); // No white flash before the page is drawn.
    if (Build.VERSION.SDK_INT < 35) {
      window.setStatusBarColor(ground);
      // Before Android 8 the icons of the navigation bar are always light: it stays black.
      if (Build.VERSION.SDK_INT >= 26) window.setNavigationBarColor(ground);
    }
    // No veil over the navigation buttons: the ground color already contrasts with them.
    if (Build.VERSION.SDK_INT >= 29) window.setNavigationBarContrastEnforced(false);
    WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, frame);
    bars.setAppearanceLightStatusBars(!night);
    bars.setAppearanceLightNavigationBars(!night);
  }

  /**
   * Phones stay upright, tablets stay in landscape, either way up. From Android
   * 16 the system ignores this on screens at least 600 dp wide; there the page
   * itself shows "Gira il tablet".
   */
  @SuppressLint("SourceLockedOrientationActivity") // The owner wants each kind of screen one way only.
  private void lockOrientation() {
    Display.Mode mode = display().getMode();
    boolean tablet = Screen.tablet(
        mode.getPhysicalWidth(), mode.getPhysicalHeight(), DisplayMetrics.DENSITY_DEVICE_STABLE);
    int wanted = tablet
        ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT;
    if (wanted != getRequestedOrientation()) setRequestedOrientation(wanted);
  }

  @SuppressWarnings("deprecation") // Activity.getDisplay exists only from Android 11.
  private Display display() {
    return Build.VERSION.SDK_INT >= 30 ? getDisplay() : getWindowManager().getDefaultDisplay();
  }

  /**
   * A change of theme or of screen size does not restart the activity, so the
   * page is not reloaded and nothing typed is lost.
   */
  @Override
  public void onConfigurationChanged(Configuration c) {
    super.onConfigurationChanged(c);
    // Resolved again for day or night: the WebView reads isLightTheme from it.
    getTheme().applyStyle(R.style.AppTheme, true);
    lockOrientation();
    paint();
    if (deadPage != null) showDeadPage(); // Made again in the colors of the new theme.
  }

  @Override
  protected void onSaveInstanceState(Bundle out) {
    super.onSaveInstanceState(out);
    web.saveState(out);
    out.putBoolean(SETTINGS_OPEN, page.settingsShown());
  }

  @Override
  protected void onDestroy() {
    main.removeCallbacks(serverTooSlow);
    main.removeCallbacks(noBackAnswer);
    main.removeCallbacks(lateInstall);
    backButton.forget();
    web.destroy();
    super.onDestroy();
  }

  /**
   * On the simulator the page is asked first: it closes what is open, or goes
   * back to the plan. A second press waits for that answer.
   */
  private void back() {
    long pressedAt = SystemClock.elapsedRealtime();
    if (page.backIsForSettings()) {
      go(BackButton.step(true, simulatorReady(), web.canGoBack(), null), pressedAt);
      return;
    }
    int question = backButton.ask();
    if (question == 0) return;
    noBackAnswer = () -> answered(question, null, pressedAt);
    main.postDelayed(noBackAnswer, BACK_TIMEOUT_MS);
    web.evaluateJavascript("window.appBack?.()", answer -> answered(question, answer, pressedAt));
  }

  private void answered(int question, String answer, long pressedAt) {
    if (!backButton.take(question)) return;
    main.removeCallbacks(noBackAnswer);
    go(BackButton.step(false, simulatorReady(), web.canGoBack(), answer), pressedAt);
  }

  private void go(BackButton.Step step, long pressedAt) {
    if (exitWarning != null) exitWarning.cancel();
    if (step == BackButton.Step.TO_BACKGROUND) {
      leaveIfConfirmed(pressedAt);
      return;
    }
    backButton.handled();
    if (step == BackButton.Step.LEAVE_SETTINGS) openSimulator();
    else if (step == BackButton.Step.PREVIOUS_PAGE) web.goBack();
  }

  /**
   * The app is never left by one press: the first one only warns. Leaving sends
   * it to the background, so reopening finds everything as it was.
   */
  private void leaveIfConfirmed(long pressedAt) {
    if (backButton.confirmExit(pressedAt, SystemClock.elapsedRealtime())) {
      moveTaskToBack(true);
      return;
    }
    exitWarning = Toast.makeText(this, "Premi ancora per uscire", Toast.LENGTH_SHORT);
    exitWarning.show();
  }

  private Config load() {
    return new Config(
        prefs.getString("device", ""),
        prefs.getString("name", ""),
        prefs.getString("server", ""),
        prefs.getString("pin", ""),
        prefs.getString("client", ""));
  }

  private void save(Config c) {
    prefs
        .edit()
        .putString("device", c.device)
        .putString("name", c.name)
        .putString("server", c.server)
        .putString("pin", c.pin)
        .putString("client", c.client)
        .apply();
  }

  private void openSettings() {
    closeDeadPage();
    page.load(true);
    backButton.forget();
    main.removeCallbacks(serverTooSlow);
    web.loadUrl(CONFIG_PAGE);
  }

  /** At a start, what waits in the copy is sent before the server's page is opened. */
  private void startSimulator() {
    load(sendFirst.take(prefs.getBoolean(WAITING, false)));
  }

  private void openSimulator() {
    load(false);
  }

  private void load(boolean send) {
    closeDeadPage();
    page.load(false);
    backButton.forget();
    String url = config.startPage(testCopy(), COPY_PAGE, send);
    if (config.isServerUrl(url)) awaitServer();
    else main.removeCallbacks(serverTooSlow);
    web.loadUrl(url);
  }

  /** The copy takes over if the server page has not arrived in time. */
  private void awaitServer() {
    main.removeCallbacks(serverTooSlow);
    main.postDelayed(serverTooSlow, SERVER_TIMEOUT_MS);
  }

  /** Il server non risponde: si usa la copia nell'app, che si collega da sola quando può. */
  private void useCopy() {
    main.removeCallbacks(serverTooSlow);
    if (page.settingsWanted() || COPY_PAGE.equals(web.getUrl())) return;
    backButton.forget();
    web.stopLoading();
    web.loadUrl(COPY_PAGE);
  }

  @SuppressWarnings("deprecation") // La versione senza flag serve per Android 12 e precedenti.
  private String versionName() {
    try {
      PackageManager pm = getPackageManager();
      return Build.VERSION.SDK_INT >= 33
          ? pm.getPackageInfo(getPackageName(), PackageManager.PackageInfoFlags.of(0)).versionName
          : pm.getPackageInfo(getPackageName(), 0).versionName;
    } catch (PackageManager.NameNotFoundException e) {
      return "";
    }
  }

  private final class Client extends WebViewClient {
    @Override
    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
      String url = r.getUrl().toString();
      if (url.startsWith("file:///android_asset/") || config.isServerUrl(url)) return false;
      // Gli altri indirizzi si aprono fuori dall'app.
      try {
        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
      } catch (android.content.ActivityNotFoundException e) {
        // Nessuna app per aprirlo: si resta dove si è.
      }
      return true;
    }

    /** Without this the app is closed when the system takes the page's process. */
    @Override
    public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
      if (v == web) rebuildPage();
      return true;
    }

    @Override
    public void onPageCommitVisible(WebView v, String url) {
      page.committed(CONFIG_PAGE.equals(url));
    }

    @Override
    public void onPageFinished(WebView v, String url) {
      if (config.isServerUrl(url)) main.removeCallbacks(serverTooSlow);
    }

    @Override
    public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
      if (r.isForMainFrame() && config.isServerUrl(r.getUrl().toString())) useCopy();
    }

    @Override
    public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse res) {
      if (r.isForMainFrame() && config.isServerUrl(r.getUrl().toString())) useCopy();
    }
  }

  /** Quello che la pagina può chiedere all'app. */
  public final class Bridge {
    @JavascriptInterface
    public String config() {
      return config.toJson();
    }

    @JavascriptInterface
    public void saveConfig(String device, String name, String server, String pin) {
      Config c = new Config(device, name, server, pin, config.client).withClient(new SecureRandom());
      if (!c.complete()) return;
      main.post(() -> {
        config = c;
        save(c);
        openSimulator();
      });
    }

    @JavascriptInterface
    public void openSettings() {
      main.post(MainActivity.this::openSettings);
    }

    @JavascriptInterface
    public void closeSettings() {
      main.post(() -> {
        if (simulatorReady()) openSimulator();
      });
    }

    /** Said by the copy of the page each time it changes; only yes or no is kept. */
    @JavascriptInterface
    public void waitingChanges(boolean waiting) {
      prefs.edit().putBoolean(WAITING, waiting).apply();
    }

    @JavascriptInterface
    public void reloadFromServer() {
      main.post(MainActivity.this::openSimulator);
    }

    @JavascriptInterface
    public String appVersion() {
      return "Versione " + versionName();
    }

    /** The data format of the page this APK carries: the server's page compares it with its own. */
    @JavascriptInterface
    public int dataFormat() {
      return getResources().getInteger(R.integer.data_format);
    }

    @JavascriptInterface
    public boolean canUpdate() {
      return canSelfUpdate();
    }

    /** The page chooses neither the file nor the address. */
    @JavascriptInterface
    public void updateApp() {
      // Said before returning: the page reads the state right after.
      startUpdate();
    }

    @JavascriptInterface
    public String updateState() {
      return Updater.status.toJson();
    }

    @JavascriptInterface
    public void allowInstall() {
      main.post(MainActivity.this::openInstallPermission);
    }

    @JavascriptInterface
    public void cancelUpdate() {
      if (Updater.status.state() == UpdateStatus.State.PERMISSION) Updater.status.cancel();
    }

    @JavascriptInterface
    public void print(String title) {
      main.post(() -> {
        PrintManager pm = getSystemService(PrintManager.class);
        String name = title == null || title.isEmpty() ? "Disposizione" : title;
        pm.print(
            name,
            web.createPrintDocumentAdapter(name),
            new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4.asLandscape()).build());
      });
    }
  }
}
