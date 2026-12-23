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
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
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
  /** A page that does not answer the back button within this time cannot keep the app open. */
  static final long BACK_TIMEOUT_MS = 500;
  /** From this smallest width on, the screen is a tablet. */
  static final int TABLET_DP = 600;
  private static final String SETTINGS_OPEN = "settingsOpen";

  private final Handler main = new Handler(Looper.getMainLooper());
  private final Runnable serverTooSlow = this::useCopy;
  private final BackButton backButton = new BackButton();
  private Runnable noBackAnswer;
  private WebView web;
  private FrameLayout frame;
  private SharedPreferences prefs;
  private Config config;
  private boolean settingsOpen;

  @SuppressLint("SetJavaScriptEnabled") // Il simulatore è una pagina web: senza JavaScript non funziona.
  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    lockOrientation(getResources().getConfiguration());
    prefs = getSharedPreferences("collegamento", MODE_PRIVATE);
    config = load();
    web = new WebView(this);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(true);
    web.setWebViewClient(new Client());
    web.addJavascriptInterface(new Bridge(), "AndroidApp");
    frame = insideSystemBars(web);
    setContentView(frame);
    paint(getResources().getConfiguration());
    getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
      @Override
      public void handleOnBackPressed() {
        back();
      }
    });
    if (state != null && web.restoreState(state) != null) {
      settingsOpen = state.getBoolean(SETTINGS_OPEN);
      return;
    }
    if (config.complete()) openSimulator();
    else openSettings();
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
  private void paint(Configuration c) {
    boolean night = (c.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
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
  private void lockOrientation(Configuration c) {
    setRequestedOrientation(
        c.smallestScreenWidthDp >= TABLET_DP
            ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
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
    lockOrientation(c);
    paint(c);
  }

  @Override
  protected void onSaveInstanceState(Bundle out) {
    super.onSaveInstanceState(out);
    web.saveState(out);
    out.putBoolean(SETTINGS_OPEN, settingsOpen);
  }

  @Override
  protected void onDestroy() {
    main.removeCallbacks(serverTooSlow);
    main.removeCallbacks(noBackAnswer);
    backButton.forget();
    web.destroy();
    super.onDestroy();
  }

  /**
   * On the simulator the page is asked first: it closes what is open, or goes
   * back to the plan. A second press waits for that answer.
   */
  private void back() {
    if (settingsOpen) {
      go(BackButton.step(true, config.complete(), web.canGoBack(), null));
      return;
    }
    int question = backButton.ask();
    if (question == 0) return;
    noBackAnswer = () -> answered(question, null);
    main.postDelayed(noBackAnswer, BACK_TIMEOUT_MS);
    web.evaluateJavascript("window.appBack?.()", answer -> answered(question, answer));
  }

  private void answered(int question, String answer) {
    if (!backButton.take(question)) return;
    main.removeCallbacks(noBackAnswer);
    go(BackButton.step(false, config.complete(), web.canGoBack(), answer));
  }

  private void go(BackButton.Step step) {
    switch (step) {
      case LEAVE_SETTINGS -> openSimulator();
      case PREVIOUS_PAGE -> web.goBack();
      case CLOSE -> finish();
      case STAY -> {}
    }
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
    settingsOpen = true;
    backButton.forget();
    main.removeCallbacks(serverTooSlow);
    web.loadUrl(CONFIG_PAGE);
  }

  private void openSimulator() {
    settingsOpen = false;
    backButton.forget();
    main.removeCallbacks(serverTooSlow);
    main.postDelayed(serverTooSlow, SERVER_TIMEOUT_MS);
    web.loadUrl(config.appUrl());
  }

  /** Il server non risponde: si usa la copia nell'app, che si collega da sola quando può. */
  private void useCopy() {
    main.removeCallbacks(serverTooSlow);
    if (settingsOpen || COPY_PAGE.equals(web.getUrl())) return;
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
        if (config.complete()) openSimulator();
      });
    }

    @JavascriptInterface
    public void reloadFromServer() {
      main.post(MainActivity.this::openSimulator);
    }

    @JavascriptInterface
    public String appVersion() {
      return "Versione " + versionName();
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
