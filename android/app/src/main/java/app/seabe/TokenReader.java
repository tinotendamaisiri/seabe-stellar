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
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Counts AI tokens in chat apps that don't show them. The person switches it on
 * in the phone's accessibility settings.
 *
 * Android only sends it the screens of the apps on the list, so it can't see
 * any other app. It keeps a number per app and day. The words themselves are
 * never stored and never leave the phone.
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
    private SeenTexts seen;
    private long waitingSince;

    // ---- What the rest of Seabe asks ----

    static boolean isOn() {
        return running != null;
    }

    /** Which apps to count in. Seabe decides that by asking what each one is. */
    static void countIn(Context context, Set<String> apps) {
        counts(context).edit().putStringSet(APPS, apps).apply();
        if (running != null) running.watch(apps);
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
                        .put("id", id)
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
        // An empty list would mean every app, so name only ourselves instead.
        info.packageNames = apps.isEmpty()
                ? new String[] {getPackageName()} : apps.toArray(new String[0]);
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
