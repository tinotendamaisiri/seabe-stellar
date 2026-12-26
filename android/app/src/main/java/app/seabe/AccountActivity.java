package app.seabe;

import android.app.Activity;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowInsets;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/**
 * The AI maker's own sign-in page. Seabe never sees the password. Once the
 * person is signed in, the tokens are counted and this closes.
 */
public class AccountActivity extends Activity {
    static final String APP = "app";
    private static final long AGAIN_MS = 4_000;

    private final Handler clock = new Handler(Looper.getMainLooper());
    private WebView web;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        String app = getIntent().getStringExtra(APP);
        String site = app == null ? null : Accounts.SITES.get(app);
        if (site == null) {
            finish();
            return;
        }
        Accounts accounts = new Accounts(this);
        TextView note = new TextView(this);
        int space = Math.round(12 * getResources().getDisplayMetrics().density);
        note.setPadding(space, space, space, space);
        web = new WebView(this);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                String host = android.net.Uri.parse(url).getHost();
                note.setText(getString(R.string.account_note, host, app));
            }
        });
        accounts.prepare(web, app, () -> clock.post(() -> {
            Toast.makeText(this, getString(R.string.account_done, app), Toast.LENGTH_LONG).show();
            finish();
        }));

        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.addView(note);
        page.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        page.setOnApplyWindowInsetsListener((view, insets) -> {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            }
            return insets;
        });
        setContentView(page);
        web.loadUrl("https://" + site);
        clock.postDelayed(new Runnable() {
            @Override
            public void run() {
                if (Accounts.isAt(web, site)) accounts.count(web);
                clock.postDelayed(this, AGAIN_MS);
            }
        }, AGAIN_MS);
    }

    @Override
    protected void onDestroy() {
        clock.removeCallbacksAndMessages(null);
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
