package app.seabe;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.os.Process;
import java.io.IOException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Base64;
import java.util.BitSet;
import java.util.List;
import okhttp3.mockwebserver.Dispatcher;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

/** A pretend phone that reports to a pretend Seabe. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class ReporterTest {
    private static final String GAME = "com.example.game";
    private static final String BROWSER = "com.example.browser";

    private final Context phone = RuntimeEnvironment.getApplication();
    private final LocalDate yesterday = LocalDate.now().minusDays(1);
    private final List<JSONObject> asked = new ArrayList<>();
    private int status = 200;
    private final MockWebServer seabe = new MockWebServer();
    private Reporter reporter;

    @Before
    public void start() throws IOException {
        seabe.setDispatcher(new Dispatcher() {
            @Override
            public MockResponse dispatch(RecordedRequest call) {
                String answer = "{\"type\":\"received\"}\n";
                try {
                    JSONObject request = new JSONObject(call.getBody().readUtf8())
                            .put("path", call.getPath())
                            .put("key", call.getHeader("authorization"));
                    asked.add(request);
                    if (call.getPath().equals("/api/assistants")) answer = "{\"ids\":[]}";
                    if (request.optBoolean("close")) {
                        answer = "{\"type\":\"moving\",\"transfer\":\"t1\"}\n" + answer;
                    }
                } catch (JSONException bad) {
                    throw new IllegalStateException(bad);
                }
                return new MockResponse().setResponseCode(status).setBody(answer);
            }
        });
        seabe.start();
        reporter = new Reporter(phone, "http://127.0.0.1:" + seabe.getPort());
        shadowOf(phone.getSystemService(AppOpsManager.class)).setMode(
                AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), phone.getPackageName(),
                AppOpsManager.MODE_ALLOWED);
        install(GAME, "Some Game");
        install(BROWSER, "Some Browser");
        IntentFilter pages = new IntentFilter(Intent.ACTION_VIEW);
        pages.addCategory(Intent.CATEGORY_BROWSABLE);
        pages.addDataScheme("https");
        shadowOf(phone.getPackageManager()).addIntentFilterForActivity(
                new ComponentName(BROWSER, BROWSER + ".Main"), pages);
    }

    @After
    public void stop() throws IOException {
        seabe.shutdown();
    }

    private void install(String id, String name) {
        PackageInfo app = new PackageInfo();
        app.packageName = id;
        app.applicationInfo = new ApplicationInfo();
        app.applicationInfo.packageName = id;
        app.applicationInfo.name = name;
        app.applicationInfo.nonLocalizedLabel = name;
        shadowOf(phone.getPackageManager()).installPackage(app);
        ComponentName main = new ComponentName(id, id + ".Main");
        IntentFilter icon = new IntentFilter(Intent.ACTION_MAIN);
        icon.addCategory(Intent.CATEGORY_LAUNCHER);
        shadowOf(phone.getPackageManager()).addActivityIfNotPresent(main);
        shadowOf(phone.getPackageManager()).addIntentFilterForActivity(main, icon);
    }

    private long yesterdayAt(int hour, int minute) {
        return yesterday.atTime(hour, minute).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
    }

    private void use(String id, long from, long to) {
        var usage = shadowOf(phone.getSystemService(UsageStatsManager.class));
        usage.addEvent(id, from, UsageEvents.Event.ACTIVITY_RESUMED);
        usage.addEvent(id, to, UsageEvents.Event.ACTIVITY_PAUSED);
    }

    private static BitSet minutes(JSONObject app) throws Exception {
        return BitSet.valueOf(Base64.getDecoder().decode(app.getString("minutes")));
    }

    private static JSONObject named(JSONArray apps, String name) throws Exception {
        for (int i = 0; i < apps.length(); i++) {
            if (apps.getJSONObject(i).getString("app").equals(name)) return apps.getJSONObject(i);
        }
        throw new AssertionError(name + " is missing from " + apps);
    }

    @Test
    public void closesYesterdayOnceAndFollowsTheMoney() throws Exception {
        use(GAME, yesterdayAt(8, 0), yesterdayAt(8, 20));
        use(BROWSER, yesterdayAt(9, 0), yesterdayAt(9, 30));
        new Sites(phone).add(yesterdayAt(9, 10), BROWSER, "instagram.com");
        reporter.connect(7, "secret");
        assertTrue(reporter.isConnected(7));
        assertFalse(reporter.isConnected(8));
        reporter.run();

        JSONObject report = asked.get(0);
        assertEquals("/api/report", report.getString("path"));
        assertEquals("Bearer secret", report.getString("key"));
        assertEquals(yesterday.toString(), report.getString("date"));
        assertEquals("phone", report.getString("source"));
        assertTrue(report.getBoolean("close"));
        JSONArray apps = report.getJSONArray("apps");
        JSONObject game = named(apps, "Some Game");
        assertEquals(GAME, game.getString("storeId"));
        assertEquals(20, minutes(game).cardinality());
        assertEquals(8 * 60, minutes(game).nextSetBit(0));
        JSONObject site = named(apps, "instagram.com");
        assertEquals(20, minutes(site).cardinality());
        assertEquals(9 * 60 + 10, minutes(site).nextSetBit(0));
        assertFalse(game.has("count"));

        int before = asked.size();
        reporter.run();
        List<JSONObject> after = asked.subList(before, asked.size());
        assertEquals("/api/arrive", after.get(0).getString("path"));
        assertEquals("t1", after.get(0).getString("transfer"));
        for (JSONObject request : after) assertFalse(request.optBoolean("close"));
    }

    @Test
    public void stopsWhenThePersonSwitchesItOff() throws Exception {
        use(GAME, yesterdayAt(8, 0), yesterdayAt(8, 20));
        reporter.connect(7, "secret");
        status = 401;
        assertThrows(IOException.class, reporter::run);
        assertFalse(reporter.isConnected(7));
        int before = asked.size();
        reporter.run();
        assertEquals(before, asked.size());
    }
}
