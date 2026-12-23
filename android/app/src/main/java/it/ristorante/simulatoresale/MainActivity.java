package it.ristorante.simulatoresale;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.print.PrintAttributes;
import android.print.PrintManager;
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
  /** Behind the system bars: the same color as the header of the simulator. */
  static final int BARS_COLOR = 0xFF7A1F2B;

  private final Handler main = new Handler(Looper.getMainLooper());
  private final Runnable serverTooSlow = this::useCopy;
  private WebView web;
  private SharedPreferences prefs;
  private Config config;
  private boolean settingsOpen;

  @SuppressLint("SetJavaScriptEnabled") // Il simulatore è una pagina web: senza JavaScript non funziona.
  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    prefs = getSharedPreferences("collegamento", MODE_PRIVATE);
    config = load();
    web = new WebView(this);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(true);
    web.setWebViewClient(new Client());
    web.addJavascriptInterface(new Bridge(), "AndroidApp");
    setContentView(insideSystemBars(web));
    getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
      @Override
      public void handleOnBackPressed() {
        back();
      }
    });
    if (state != null && web.restoreState(state) != null) return;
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
    frame.setBackgroundColor(BARS_COLOR);
    frame.addView(page);
    ViewCompat.setOnApplyWindowInsetsListener(frame, (v, insets) -> {
      Insets i = insets.getInsets(
          WindowInsetsCompat.Type.systemBars()
              | WindowInsetsCompat.Type.displayCutout()
              | WindowInsetsCompat.Type.ime());
      v.setPadding(i.left, i.top, i.right, i.bottom);
      return WindowInsetsCompat.CONSUMED;
    });
    // Light icons on the dark color.
    WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), frame);
    bars.setAppearanceLightStatusBars(false);
    bars.setAppearanceLightNavigationBars(false);
    return frame;
  }

  @Override
  protected void onSaveInstanceState(Bundle out) {
    super.onSaveInstanceState(out);
    web.saveState(out);
  }

  @Override
  protected void onDestroy() {
    main.removeCallbacks(serverTooSlow);
    web.destroy();
    super.onDestroy();
  }

  /** Indietro: chiude la configurazione, torna alla pagina precedente o esce. */
  private void back() {
    if (settingsOpen && config.complete()) openSimulator();
    else if (web.canGoBack()) web.goBack();
    else finish();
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
    main.removeCallbacks(serverTooSlow);
    web.loadUrl(CONFIG_PAGE);
  }

  private void openSimulator() {
    settingsOpen = false;
    main.removeCallbacks(serverTooSlow);
    main.postDelayed(serverTooSlow, SERVER_TIMEOUT_MS);
    web.loadUrl(config.appUrl());
  }

  /** Il server non risponde: si usa la copia nell'app, che si collega da sola quando può. */
  private void useCopy() {
    main.removeCallbacks(serverTooSlow);
    if (settingsOpen || COPY_PAGE.equals(web.getUrl())) return;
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
