package it.ristorante.simulatoresale;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.OpenableColumns;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {
  private static final int REQ_OPEN = 41, REQ_CREATE = 42;
  private WebView web;
  private SharedPreferences prefs;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    prefs = getSharedPreferences("sync", MODE_PRIVATE);
    web = new WebView(this);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setDatabaseEnabled(true);
    s.setAllowFileAccess(true);
    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl();
        if ("file".equals(u.getScheme())) return false;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) {}
        return true;
      }
    });
    web.addJavascriptInterface(new Bridge(), "AndroidApp");
    setContentView(web);
    if (b != null) web.restoreState(b); else web.loadUrl("file:///android_asset/index.html");
  }

  private void js(final String code) {
    runOnUiThread(new Runnable() { public void run() { web.evaluateJavascript(code, null); } });
  }

  private Uri linked() {
    String u = prefs.getString("uri", null);
    return u == null ? null : Uri.parse(u);
  }

  private String nameOf(Uri uri) {
    String n = null;
    try (Cursor c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
      if (c != null && c.moveToFirst()) n = c.getString(0);
    } catch (Exception e) {}
    return n != null ? n : uri.getLastPathSegment();
  }

  public class Bridge {
    @JavascriptInterface public void print(final String title) {
      runOnUiThread(new Runnable() { public void run() {
        PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
        String name = (title == null || title.isEmpty()) ? "Disposizione" : title;
        pm.print(name, web.createPrintDocumentAdapter(name),
          new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4.asLandscape()).build());
      }});
    }

    @JavascriptInterface public String syncName() {
      Uri u = linked();
      return u == null ? "" : prefs.getString("name", "file collegato");
    }

    @JavascriptInterface public void syncPick(final boolean create) {
      runOnUiThread(new Runnable() { public void run() {
        Intent i = new Intent(create ? Intent.ACTION_CREATE_DOCUMENT : Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(create ? "application/json" : "*/*");
        if (create) i.putExtra(Intent.EXTRA_TITLE, "serate-simulatore.json");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try { startActivityForResult(i, create ? REQ_CREATE : REQ_OPEN); }
        catch (Exception e) { js("window.__sync&&__sync.onError(" + JSONObject.quote("Selettore di file non disponibile") + ")"); }
      }});
    }

    @JavascriptInterface public void syncUnlink() {
      prefs.edit().remove("uri").remove("name").apply();
    }

    @JavascriptInterface public void syncRead() {
      final Uri u = linked();
      if (u == null) { js("window.__sync&&__sync.onRead(null)"); return; }
      new Thread(new Runnable() { public void run() {
        try (InputStream in = getContentResolver().openInputStream(u)) {
          ByteArrayOutputStream bo = new ByteArrayOutputStream();
          byte[] buf = new byte[8192]; int n;
          while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
          js("window.__sync&&__sync.onRead(" + JSONObject.quote(new String(bo.toByteArray(), StandardCharsets.UTF_8)) + ")");
        } catch (Exception e) {
          js("window.__sync&&__sync.onError(" + JSONObject.quote("Non riesco a leggere il file: " + e.getMessage()) + ")");
        }
      }}).start();
    }

    @JavascriptInterface public void syncWrite(final String content) {
      final Uri u = linked();
      if (u == null) return;
      new Thread(new Runnable() { public void run() {
        ContentResolver cr = getContentResolver();
        OutputStream out = null;
        try {
          try { out = cr.openOutputStream(u, "wt"); } catch (Exception e) { out = null; }
          if (out == null) out = cr.openOutputStream(u, "w");
          out.write(content.getBytes(StandardCharsets.UTF_8));
          out.flush();
          js("window.__sync&&__sync.onWritten()");
        } catch (Exception e) {
          js("window.__sync&&__sync.onError(" + JSONObject.quote("Non riesco a scrivere il file: " + e.getMessage()) + ")");
        } finally {
          try { if (out != null) out.close(); } catch (Exception e) {}
        }
      }}).start();
    }
  }

  @Override protected void onActivityResult(int req, int res, Intent data) {
    super.onActivityResult(req, res, data);
    if (req != REQ_OPEN && req != REQ_CREATE) return;
    if (res != RESULT_OK || data == null || data.getData() == null) { js("window.__sync&&__sync.onLinked(null)"); return; }
    Uri u = data.getData();
    boolean persisted = true;
    try {
      getContentResolver().takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
    } catch (Exception e) { persisted = false; }
    String name = nameOf(u);
    prefs.edit().putString("uri", u.toString()).putString("name", name).apply();
    js("window.__sync&&__sync.onLinked(" + JSONObject.quote(name) + "," + (req == REQ_CREATE) + "," + persisted + ")");
  }

  @Override protected void onResume() {
    super.onResume();
    if (web != null) js("window.__sync&&__sync.onResume&&__sync.onResume()");
  }

  @Override protected void onSaveInstanceState(Bundle o) { super.onSaveInstanceState(o); web.saveState(o); }
  @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
}
