package app.seabe;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.window.OnBackInvokedDispatcher;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Shows Seabe's website, and lets it switch on the counting on this phone. Every
 * other page opens in the browser, so nobody else's page can do that.
 */
public class MainActivity extends Activity {
    private static final Uri HOME = Uri.parse(BuildConfig.URL);

    /** Longer than that, and the account isn't going to answer. */
    private static final long COUNTING_MS = 90_000;

    private WebView web;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri to = request.getUrl();
                if (HOME.getScheme().equals(to.getScheme())
                        && HOME.getAuthority().equals(to.getAuthority())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, to));
                } catch (ActivityNotFoundException noBrowser) {
                    // Nothing can show this link, so stay where we are.
                }
                return true;
            }
        });
        web.addJavascriptInterface(new Phone(), "SeabePhone");
        // Keeps the page clear of the status bar, the navigation bar and the keyboard.
        web.setOnApplyWindowInsetsListener((view, insets) -> {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                ((android.view.View) view.getParent())
                        .setPadding(bars.left, bars.top, bars.right, bars.bottom);
            }
            return insets;
        });
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
        setContentView(web);
        if (saved == null) web.loadUrl(BuildConfig.URL);
        else web.restoreState(saved);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    /** Coming back, perhaps from the settings with the permission just given. */
    @Override
    protected void onResume() {
        super.onResume();
        web.evaluateJavascript("window.dispatchEvent(new Event('seabe-phone'))", null);
        countAccounts();
    }

    /** Back goes back in the page first, and leaves the app after that. */
    private void back() {
        if (web.canGoBack()) web.goBack();
        else finish();
    }

    private void open(String settings) {
        startActivity(new Intent(settings));
    }

    /** Reports now, and tells the page how that went. */
    private void report() {
        new Thread(() -> {
            String problem = "";
            try {
                new Reporter(this).run();
            } catch (IOException | JSONException failed) {
                problem = String.valueOf(failed.getMessage());
            }
            String detail = JSONObject.quote(problem);
            runOnUiThread(() -> web.evaluateJavascript("window.dispatchEvent("
                    + "new CustomEvent('seabe-reported', { detail: " + detail + " }))", null));
        }).start();
    }

    /** What the website can ask this phone. It never gets the usage itself. */
    private final class Phone {
        private final Usage usage = new Usage(MainActivity.this);
        private final Reporter reporter = new Reporter(MainActivity.this);

        /** Whether the person lets Seabe see the time in each app. */
        @JavascriptInterface
        public boolean isAllowed() {
            return usage.isAllowed();
        }

        /** Opens the phone's own page where the person can allow this, or stop it. */
        @JavascriptInterface
        public void openSettings() {
            Intent page = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
            try {
                startActivity(page.setData(Uri.fromParts("package", getPackageName(), null)));
            } catch (ActivityNotFoundException onlyTheList) {
                open(Settings.ACTION_USAGE_ACCESS_SETTINGS);
            }
        }

        /** Whether tokens and websites are being counted on this phone. */
        @JavascriptInterface
        public boolean isCounting() {
            return TokenReader.isOn();
        }

        /** Opens the phone's page to switch that counter on or off. */
        @JavascriptInterface
        public void openCounter() {
            open(Settings.ACTION_ACCESSIBILITY_SETTINGS);
        }

        @JavascriptInterface
        public boolean isConnected(int pot) {
            return reporter.isConnected(pot);
        }

        /** Gives this phone its key for a pot. From then on it reports by itself. */
        @JavascriptInterface
        public void connect(int pot, String key) {
            reporter.connect(pot, key);
            ReportJob.schedule(MainActivity.this);
        }

        /** Sends a report now. The page hears "seabe-reported" when it is done. */
        @JavascriptInterface
        public void report() {
            MainActivity.this.report();
        }

        /** The AI accounts that can be counted, as JSON: { name: whether it is connected }. */
        @JavascriptInterface
        public String accounts() throws JSONException {
            Accounts accounts = new Accounts(MainActivity.this);
            JSONObject all = new JSONObject();
            for (String app : Accounts.SITES.keySet()) all.put(app, accounts.isConnected(app));
            return all.toString();
        }

        /** Opens the maker's own page to sign in, and counts the tokens there. */
        @JavascriptInterface
        public void openAccount(String app) {
            startActivity(new Intent(MainActivity.this, AccountActivity.class)
                    .putExtra(AccountActivity.APP, app));
        }
    }

    // ---- Accounts that are signed in already ----

    private final List<WebView> counting = new ArrayList<>();

    /** Counts again in the background, on pages that nobody sees. */
    private void countAccounts() {
        if (!counting.isEmpty()) return;
        Accounts accounts = new Accounts(this);
        Accounts.SITES.forEach((app, site) -> {
            if (!accounts.isConnected(app)) return;
            WebView page = new WebView(this);
            counting.add(page);
            Runnable close = () -> {
                if (counting.remove(page)) page.destroy();
            };
            accounts.prepare(page, app, () -> runOnUiThread(close));
            page.setWebViewClient(new WebViewClient() {
                @Override
                public void onPageFinished(WebView view, String url) {
                    if (Accounts.isAt(view, site)) accounts.count(view);
                }
            });
            page.loadUrl("https://" + site);
            web.postDelayed(close, COUNTING_MS);
        });
    }
}
