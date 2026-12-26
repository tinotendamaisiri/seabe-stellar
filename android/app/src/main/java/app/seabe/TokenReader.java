package app.seabe;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Handler;
import android.os.Looper;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Counts AI tokens in chat apps that don't show them, and notes which website a
 * browser shows. The person switches it on in the phone's accessibility settings.
 *
 * Android only sends it the screens of the AI apps and browsers on this phone,
 * so it can't see any other app. In a browser it reads the address bar and
 * nothing else. It keeps a number per AI app and day, and the names of sites.
 * The words themselves are never stored and never leave the phone.
 */
public class TokenReader extends AccessibilityService {
    private static final String COUNTS = "tokens";
    private static final String APPS = "apps";
    /** Waits for the screen to settle, but not for the end of a long answer. */
    private static final long SETTLE_MS = 700;
    private static final long LONGEST_WAIT_MS = 2_500;

    private static TokenReader running;

    private final Handler clock = new Handler(Looper.getMainLooper());
    private final Runnable look = this::look;
    private final Map<String, ChatCounter> chats = new HashMap<>();
    /** The site each browser showed last. */
    private final Map<String, String> showing = new HashMap<>();
    private Set<String> browsers = Set.of();
    private Sites sites;
    private SeenTexts seen;
    private long waitingSince;

    // ---- What the rest of Seabe asks ----

    static boolean isOn() {
        return running != null;
    }

    /** Counts in these apps too. Seabe decides that by asking what each one is. */
    static void countAlsoIn(Context context, Set<String> found) {
        Set<String> apps = new HashSet<>(counts(context).getStringSet(APPS, Set.of()));
        apps.addAll(found);
        counts(context).edit().putStringSet(APPS, apps).apply();
        if (running != null) running.clock.post(() -> running.watch(apps));
    }

    static JSONArray on(Context context, LocalDate day) throws JSONException {
        PackageManager phone = context.getPackageManager();
        JSONArray found = new JSONArray();
        for (Map.Entry<String, ?> entry : counts(context).getAll().entrySet()) {
            if (!entry.getKey().startsWith(day + " ")) continue;
            String id = entry.getKey().substring(11);
            try {
                CharSequence name = phone.getApplicationLabel(phone.getApplicationInfo(id, 0));
                found.put(new JSONObject()
                        .put("app", name.toString())
                        .put("storeId", id)
                        .put("tokens", entry.getValue()));
            } catch (PackageManager.NameNotFoundException gone) {
                // Uninstalled since, so there is no name to look up.
            }
        }
        return found;
    }

    private static SharedPreferences counts(Context context) {
        return context.getSharedPreferences(COUNTS, MODE_PRIVATE);
    }

    // ---- The service ----

    @Override
    protected void onServiceConnected() {
        seen = new SeenTexts(this);
        sites = new Sites(this);
        browsers = Usage.browsers(getPackageManager());
        running = this;
        watch(counts(this).getStringSet(APPS, Set.of()));
    }

    @Override
    public void onDestroy() {
        running = null;
        clock.removeCallbacks(look);
        super.onDestroy();
    }

    @Override
    public void onInterrupt() {
        // Nothing to stop: it never speaks or acts.
    }

    private void watch(Set<String> apps) {
        AccessibilityServiceInfo info = getServiceInfo();
        // An empty list would mean every app, so name ourselves as well.
        Set<String> watched = new HashSet<>(apps);
        watched.addAll(browsers);
        watched.add(getPackageName());
        info.packageNames = watched.toArray(new String[0]);
        setServiceInfo(info);
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        long now = System.currentTimeMillis();
        if (waitingSince == 0) waitingSince = now;
        clock.removeCallbacks(look);
        clock.postDelayed(look, Math.max(0,
                Math.min(SETTLE_MS, waitingSince + LONGEST_WAIT_MS - now)));
    }

    private void look() {
        waitingSince = 0;
        AccessibilityNodeInfo screen = getRootInActiveWindow();
        if (screen == null || screen.getPackageName() == null) return;
        String app = screen.getPackageName().toString();
        if (browsers.contains(app)) {
            noteSite(app, screen);
            return;
        }
        if (!counts(this).getStringSet(APPS, Set.of()).contains(app)) return;

        List<String> texts = new ArrayList<>();
        StringBuilder draft = new StringBuilder();
        read(screen, texts, draft, 0);
        long tokens = chats.computeIfAbsent(app, a -> new ChatCounter(seen::add))
                .look(texts, draft.toString());
        if (tokens == 0) return;
        String key = LocalDate.now() + " " + app;
        SharedPreferences counts = counts(this);
        counts.edit().putLong(key, counts.getLong(key, 0) + tokens).apply();
    }

    private void noteSite(String browser, AccessibilityNodeInfo screen) {
        String site = siteOn(screen, 0);
        // The address bar hides while someone scrolls. Then it is still the same site.
        if (site == null || site.equals(showing.put(browser, site))) return;
        sites.add(System.currentTimeMillis(), browser, site);
    }

    /** The site in the address bar, "" for none that counts, or null if there is no bar. */
    private static String siteOn(AccessibilityNodeInfo node, int depth) {
        if (depth > 40 || !node.isVisibleToUser()) return null;
        String id = node.getViewIdResourceName();
        String name = id == null ? "" : id.substring(id.indexOf('/') + 1).toLowerCase(Locale.ROOT);
        // Private tabs stay private.
        if (name.contains("incognito") || name.contains("private")) return "";
        boolean isBar = name.contains("url") || name.contains("address") || name.contains("location")
                || name.contains("omnibox");
        // While it is being typed in, the address isn't where they are yet.
        if (isBar && !node.isFocused() && node.getText() != null) {
            String site = Sites.siteIn(node.getText().toString());
            if (site != null) return site;
        }
        // The page itself is none of our business.
        if ("android.webkit.WebView".contentEquals(String.valueOf(node.getClassName()))) return null;
        String found = null;
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            String site = child == null ? null : siteOn(child, depth + 1);
            if ("".equals(site)) return "";
            if (site != null && found == null) found = site;
        }
        return found;
    }

    private static void read(
            AccessibilityNodeInfo node, List<String> texts, StringBuilder draft, int depth) {
        if (depth > 60 || !node.isVisibleToUser() || node.isPassword()) return;
        CharSequence text = node.getText();
        if (node.isEditable()) {
            if (text != null && !node.isShowingHintText()) draft.append(text);
            return;
        }
        int found = texts.size();
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) read(child, texts, draft, depth + 1);
        }
        // Web pages repeat their children's words in the parent.
        if (texts.size() > found) return;
        if (text == null) text = node.getContentDescription();
        if (text == null) return;
        for (String line : text.toString().split("\n")) {
            if (!line.isBlank()) texts.add(line.strip());
        }
    }
}
