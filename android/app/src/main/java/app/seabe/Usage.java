package app.seabe;

import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Process;
import android.util.Base64;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Arrays;
import java.util.BitSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** How long each app was on the screen, as the phone itself recorded it. */
final class Usage {
    /** An app opened before midnight still counts from midnight on. */
    private static final long BEFORE_MS = 6 * 60 * 60 * 1000L;

    private static final long MINUTE_MS = 60_000;
    private static final int MINUTES = 24 * 60;

    private final Context context;

    Usage(Context context) {
        this.context = context;
    }

    boolean isAllowed() {
        AppOpsManager ops = context.getSystemService(AppOpsManager.class);
        int mode = ops.unsafeCheckOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.getPackageName());
        return mode == AppOpsManager.MODE_ALLOWED;
    }

    /**
     * Every app with an icon that was used on this day, whichever apps the phone
     * has. The home screen and Seabe itself are left out.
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
            if (phone.getLaunchIntentForPackage(id) == null) continue;
            try {
                CharSequence name = phone.getApplicationLabel(phone.getApplicationInfo(id, 0));
                apps.put(new JSONObject()
                        .put("app", name.toString())
                        .put("id", id)
                        .put("minutes", minutes.cardinality())
                        .put("when", asText(minutes)));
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
                        add(total, app, since.get(app), at, start);
                    }
                    break;
                case UsageEvents.Event.SCREEN_NON_INTERACTIVE:
                case UsageEvents.Event.DEVICE_SHUTDOWN:
                    closeAll(open, since, total, start, at);
                    break;
                default:
                    break;
            }
        }
        closeAll(open, since, total, start, end);
        return total;
    }

    private static void closeAll(Map<String, Set<String>> open, Map<String, Long> since,
            Map<String, long[]> total, long start, long at) {
        for (Map.Entry<String, Set<String>> app : open.entrySet()) {
            if (app.getValue().isEmpty()) continue;
            add(total, app.getKey(), since.get(app.getKey()), at, start);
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
