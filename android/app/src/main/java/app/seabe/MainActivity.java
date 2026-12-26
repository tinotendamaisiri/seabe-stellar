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
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import org.json.JSONException;

/**
 * Shows Seabe's website and gives it the one thing a website can't have: how
 * long each app on this phone was used. Every other page opens in the browser,
 * so nobody else's page can ask for it.
 */
public class MainActivity extends Activity {
    private static final Uri HOME = Uri.parse(BuildConfig.URL);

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
        web.addJavascriptInterface(new Phone(new Usage(this)), "SeabePhone");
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
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    /** What the website can ask this phone. */
    private final class Phone {
        private final Usage usage;

        Phone(Usage usage) {
            this.usage = usage;
        }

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
                startActivity(page.setData(null));
            }
        }

        /** Today's date on this phone, as YYYY-MM-DD. */
        @JavascriptInterface
        public String today() {
            return LocalDate.now().toString();
        }

        /** The apps used on one day, as JSON: [{"app", "id", "minutes"}]. */
        @JavascriptInterface
        public String usageOn(String date) {
            try {
                return usage.isAllowed() ? usage.on(LocalDate.parse(date)).toString() : "[]";
            } catch (DateTimeParseException | JSONException bad) {
                return "[]";
            }
        }
    }
}
