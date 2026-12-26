package app.seabe;

import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Process;
import android.util.Base64;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Arrays;
import java.util.BitSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** When each app and website was on the screen, as the phone itself recorded it. */
final class Usage {
    /** An app opened before midnight still counts from midnight on. */
    private static final long BEFORE_MS = 6 * 60 * 60 * 1000L;

    private static final long MINUTE_MS = 60_000;
    private static final int MINUTES = 24 * 60;

    /** Sets a website apart from an app with the same name. */
    private static final String SITE = "site:";

    private final Context context;
    private final Set<String> browsers;

    Usage(Context context) {
        this.context = context;
        browsers = browsers(context.getPackageManager());
    }

    boolean isAllowed() {
        AppOpsManager ops = context.getSystemService(AppOpsManager.class);
        int mode = ops.unsafeCheckOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.getPackageName());
        return mode == AppOpsManager.MODE_ALLOWED;
    }

    /**
     * Every app with an icon that was used on this day, whichever apps the phone
     * has, and every website if the person lets Seabe see those. The home screen
     * and Seabe itself are left out.
     */
    JSONArray on(LocalDate day) throws JSONException {
        ZoneId here = ZoneId.systemDefault();
        long start = day.atStartOfDay(here).toInstant().toEpochMilli();
        long end = Math.min(
                day.plusDays(1).atStartOfDay(here).toInstant().toEpochMilli(),
                System.currentTimeMillis());
        Map<String, BitSet> times = minutesOnScreen(start, end);
        PackageManager phone = context.getPackageManager();
        Set<String> ignored = homeScreens(phone);
        ignored.add(context.getPackageName());

        JSONArray apps = new JSONArray();
        for (Map.Entry<String, BitSet> entry : times.entrySet()) {
            String id = entry.getKey();
            BitSet minutes = entry.getValue();
            if (minutes.isEmpty() || ignored.contains(id)) continue;
            if (id.startsWith(SITE)) {
                apps.put(new JSONObject()
                        .put("app", id.substring(SITE.length()))
                        .put("count", minutes.cardinality())
                        .put("minutes", asText(minutes)));
                continue;
            }
            if (phone.getLaunchIntentForPackage(id) == null) continue;
            try {
                CharSequence name = phone.getApplicationLabel(phone.getApplicationInfo(id, 0));
                apps.put(new JSONObject()
                        .put("app", name.toString())
                        .put("storeId", id)
                        .put("count", minutes.cardinality())
                        .put("minutes", asText(minutes)));
            } catch (PackageManager.NameNotFoundException gone) {
                // Uninstalled since, so there is no name to look up.
            }
        }
        return apps;
    }

    /** Which minutes since `start` each app was in front for at least half of. */
    private Map<String, BitSet> minutesOnScreen(long start, long end) {
        Map<String, long[]> spent = timeOnScreen(start, end);
        Map<String, BitSet> found = new HashMap<>();
        for (Map.Entry<String, long[]> app : spent.entrySet()) {
            BitSet minutes = new BitSet(MINUTES);
            for (int i = 0; i < MINUTES; i++) {
                if (app.getValue()[i] >= MINUTE_MS / 2) minutes.set(i);
            }
            found.put(app.getKey(), minutes);
        }
        return found;
    }

    private static String asText(BitSet minutes) {
        return Base64.encodeToString(
                Arrays.copyOf(minutes.toByteArray(), MINUTES / 8), Base64.NO_WRAP);
    }

    /** How long each app was in front, for every minute since `start`. */
    private Map<String, long[]> timeOnScreen(long start, long end) {
        UsageEvents events = context.getSystemService(UsageStatsManager.class)
                .queryEvents(start - BEFORE_MS, end);
        Map<String, long[]> total = new HashMap<>();
        List<Sites.Visit> visits = new Sites(context).all();
        Spans spans = (app, from, to) -> {
            add(total, app, from, to, start);
            if (browsers.contains(app)) {
                Sites.divide(visits, app, from, to,
                        (site, since, until) -> add(total, SITE + site, since, until, start));
            }
        };
        // An app counts from its first open screen until its last one closes.
        Map<String, Set<String>> open = new HashMap<>();
        Map<String, Long> since = new HashMap<>();
        UsageEvents.Event event = new UsageEvents.Event();
        while (events != null && events.getNextEvent(event)) {
            String app = event.getPackageName();
            long at = event.getTimeStamp();
            String screen = event.getClassName() + "#";
            switch (event.getEventType()) {
                case UsageEvents.Event.ACTIVITY_RESUMED:
                    if (open.computeIfAbsent(app, a -> new HashSet<>()).isEmpty()) since.put(app, at);
                    open.get(app).add(screen);
                    break;
                case UsageEvents.Event.ACTIVITY_PAUSED:
                case UsageEvents.Event.ACTIVITY_STOPPED:
                    Set<String> screens = open.get(app);
                    if (screens != null && screens.remove(screen) && screens.isEmpty()) {
                        spans.add(app, since.get(app), at);
                    }
                    break;
                case UsageEvents.Event.SCREEN_NON_INTERACTIVE:
                case UsageEvents.Event.DEVICE_SHUTDOWN:
                    closeAll(open, since, spans, at);
                    break;
                default:
                    break;
            }
        }
        closeAll(open, since, spans, end);
        return total;
    }

    private interface Spans {
        void add(String app, long from, long to);
    }

    private static void closeAll(Map<String, Set<String>> open, Map<String, Long> since,
            Spans spans, long at) {
        for (Map.Entry<String, Set<String>> app : open.entrySet()) {
            if (app.getValue().isEmpty()) continue;
            spans.add(app.getKey(), since.get(app.getKey()), at);
            app.getValue().clear();
        }
    }

    private static void add(
            Map<String, long[]> total, String app, long from, long to, long start) {
        for (long at = Math.max(from, start); at < to; ) {
            long minute = (at - start) / MINUTE_MS;
            // A day with an extra hour, when the clocks go back.
            if (minute >= MINUTES) return;
            long next = Math.min(to, start + (minute + 1) * MINUTE_MS);
            total.computeIfAbsent(app, a -> new long[MINUTES])[(int) minute] += next - at;
            at = next;
        }
    }

    /** The apps that open any web address, whichever this phone has. */
    static Set<String> browsers(PackageManager phone) {
        Intent page = new Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com"))
                .addCategory(Intent.CATEGORY_BROWSABLE);
        Set<String> found = new HashSet<>();
        for (ResolveInfo info : phone.queryIntentActivities(page, PackageManager.MATCH_ALL)) {
            found.add(info.activityInfo.packageName);
        }
        return found;
    }

    private static Set<String> homeScreens(PackageManager phone) {
        Intent home = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
        Set<String> found = new HashSet<>();
        for (ResolveInfo info : phone.queryIntentActivities(home, 0)) {
            // Settings answers as a fallback home screen on some phones.
            found.add(info.activityInfo.packageName);
        }
        return found;
    }
}
