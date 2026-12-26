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
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;

/**
 * Shows Seabe's website and gives it the one thing a website can't have: how
 * much each app on this phone was used. Every other page opens in the browser,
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

    private void open(String settings) {
        startActivity(new Intent(settings));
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
                open(Settings.ACTION_USAGE_ACCESS_SETTINGS);
            }
        }

        /** Whether tokens are being counted in the AI apps on this phone. */
        @JavascriptInterface
        public boolean isCounting() {
            return TokenReader.isOn();
        }

        /** Opens the phone's page to switch the token counter on or off. */
        @JavascriptInterface
        public void openCounter() {
            open(Settings.ACTION_ACCESSIBILITY_SETTINGS);
        }

        /** Which apps to count tokens in, as a JSON list of their ids. */
        @JavascriptInterface
        public void countIn(String ids) {
            try {
                JSONArray list = new JSONArray(ids);
                Set<String> apps = new HashSet<>();
                for (int i = 0; i < list.length(); i++) apps.add(list.getString(i));
                TokenReader.countIn(MainActivity.this, apps);
            } catch (JSONException bad) {
                // Keep counting in the apps we already have.
            }
        }

        /** The tokens counted on one day, as JSON: [{"app", "id", "tokens"}]. */
        @JavascriptInterface
        public String tokensOn(String date) {
            try {
                return TokenReader.on(MainActivity.this, LocalDate.parse(date)).toString();
            } catch (DateTimeParseException | JSONException bad) {
                return "[]";
            }
        }

        /** Today's date on this phone, as YYYY-MM-DD. */
        @JavascriptInterface
        public String today() {
            return LocalDate.now().toString();
        }

        /**
         * The apps used on one day, as JSON: [{"app", "id", "minutes", "when"}].
         * `when` has a bit for each minute of the day, in base64.
         */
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
