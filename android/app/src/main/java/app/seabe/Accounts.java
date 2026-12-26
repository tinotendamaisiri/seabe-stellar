package app.seabe;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.io.IOException;
import java.io.InputStream;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Counts the tokens of someone's AI account, on the maker's own website where
 * they signed in themselves. The sign-in stays in this phone's web view, the
 * chats are counted there, and only a number per day comes out.
 */
final class Accounts {
    /** The accounts that browser/accounts.js knows how to count. */
    static final Map<String, String> SITES = Map.of("Claude", "claude.ai", "ChatGPT", "chatgpt.com");

    private static final String CONNECTED = "connected ";

    private final Context context;
    private final SharedPreferences store;

    Accounts(Context context) {
        this.context = context;
        store = context.getSharedPreferences("accounts", Context.MODE_PRIVATE);
    }

    boolean isConnected(String app) {
        return store.getBoolean(CONNECTED + app, false);
    }

    /** One day's tokens, as Seabe wants them reported. */
    JSONArray on(LocalDate day) throws JSONException {
        JSONArray found = new JSONArray();
        for (String app : SITES.keySet()) {
            long tokens = store.getLong(day + " " + app, 0);
            if (tokens > 0) found.put(new JSONObject().put("app", app).put("tokens", tokens));
        }
        return found;
    }

    static boolean isAt(WebView web, String site) {
        String url = web.getUrl();
        if (url == null) return false;
        Uri at = Uri.parse(url);
        return "https".equals(at.getScheme()) && site.equals(at.getHost());
    }

    /** What the counting script hands back. It can only bring numbers. */
    final class Result {
        private final String app;
        private final Runnable done;

        Result(String app, Runnable done) {
            this.app = app;
            this.done = done;
        }

        @JavascriptInterface
        public void found(long yesterday, long today) {
            LocalDate now = LocalDate.now();
            keep(now.minusDays(1), yesterday);
            keep(now, today);
            store.edit().putBoolean(CONNECTED + app, true).apply();
            done.run();
        }

        /** A day's number only goes up, even if a chat was deleted since. */
        private void keep(LocalDate day, long tokens) {
            String key = day + " " + app;
            if (tokens > store.getLong(key, 0)) store.edit().putLong(key, tokens).apply();
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    void prepare(WebView web, String app, Runnable done) {
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.addJavascriptInterface(new Result(app, done), "SeabeResult");
    }

    /** Counts on the page that is open. Nothing comes back if nobody is signed in. */
    void count(WebView web) {
        ZoneId here = ZoneId.systemDefault();
        LocalDate today = LocalDate.now();
        long now = today.atStartOfDay(here).toInstant().toEpochMilli();
        long before = today.minusDays(1).atStartOfDay(here).toInstant().toEpochMilli();
        try {
            web.evaluateJavascript(script("count.js") + "\n" + script("accounts.js")
                    + "\nif (!window.seabeCounting) { window.seabeCounting = true;"
                    + " seabeAccount([" + before + "," + now + "])"
                    + ".then((f) => f && SeabeResult.found(f.tokens[0], f.tokens[1]))"
                    + ".catch(() => {}).finally(() => { window.seabeCounting = false; }); }", null);
        } catch (IOException missing) {
            throw new IllegalStateException(missing);
        }
    }

    private String script(String name) throws IOException {
        try (InputStream in = context.getAssets().open(name)) {
            return Text.of(in);
        }
    }
}
