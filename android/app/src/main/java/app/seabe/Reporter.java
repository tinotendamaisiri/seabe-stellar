package app.seabe;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Reports what this phone saw to Seabe: today so far, and each finished day once
 * more the next morning, which turns it into shares. See docs/reporting.md.
 */
final class Reporter {
    /** A long weekend, in which a closed market can hold up a day. */
    private static final int CLOSE_DAYS = 4;
    private static final int MOST_APPS = 12;
    private static final int PATIENCE_MS = 5 * 60_000;

    private static final Object ONE_AT_A_TIME = new Object();

    private final Context context;
    private final String seabe;
    private final SharedPreferences store;

    Reporter(Context context) {
        this(context, BuildConfig.URL);
    }

    Reporter(Context context, String seabe) {
        this.context = context;
        this.seabe = seabe;
        store = context.getSharedPreferences("report", Context.MODE_PRIVATE);
    }

    /** Whether this phone reports to this pot. */
    boolean isConnected(int pot) {
        return store.getInt("pot", -1) == pot;
    }

    void connect(int pot, String key) {
        store.edit().clear().putInt("pot", pot).putString("key", key)
                .putString("since", LocalDate.now().minusDays(1).toString()).apply();
    }

    /** Sends everything there is. Takes a while, so never call it on the screen's thread. */
    void run() throws IOException, JSONException {
        synchronized (ONE_AT_A_TIME) {
            if (store.getString("key", null) == null) return;
            follow();
            LocalDate today = LocalDate.now();
            LocalDate since = LocalDate.parse(store.getString("since", today.toString()));
            for (int back = CLOSE_DAYS; back >= 0; back--) {
                LocalDate day = today.minusDays(back);
                boolean close = back > 0;
                String done = "closed " + day;
                if (day.isBefore(since) || today.toString().equals(store.getString(done, null))) continue;
                report(today, day, close);
                if (close) store.edit().putString(done, today.toString()).apply();
            }
            new Sites(context).tidy(System.currentTimeMillis());
            findAssistants(today);
        }
    }

    private void report(LocalDate today, LocalDate day, boolean close) throws IOException, JSONException {
        JSONArray seen = seenOn(day);
        JSONArray accounts = new Accounts(context).on(day);
        boolean last = seen.length() == 0;
        if (accounts.length() > 0) send(today, day, "account", accounts, close && last);
        if (!last) send(today, day, "phone", seen, close);
    }

    /** Tokens where they were counted, and the longest used of everything else. */
    private JSONArray seenOn(LocalDate day) throws JSONException {
        JSONArray seen = TokenReader.on(context, day);
        Set<String> counted = new HashSet<>();
        for (int i = 0; i < seen.length(); i++) counted.add(seen.getJSONObject(i).getString("storeId"));
        Usage usage = new Usage(context);
        List<JSONObject> timed = new ArrayList<>();
        JSONArray all = usage.isAllowed() ? usage.on(day) : new JSONArray();
        for (int i = 0; i < all.length(); i++) {
            JSONObject app = all.getJSONObject(i);
            if (!counted.contains(app.optString("storeId"))) timed.add(app);
        }
        timed.sort(Comparator.comparingInt((JSONObject app) -> app.optInt("count")).reversed());
        for (JSONObject app : timed.subList(0, Math.min(MOST_APPS, timed.size()))) {
            app.remove("count");
            seen.put(app);
        }
        return seen;
    }

    private void send(LocalDate today, LocalDate day, String source, JSONArray apps, boolean close)
            throws IOException, JSONException {
        String answer = post("/api/report", new JSONObject()
                .put("today", today.toString())
                .put("date", day.toString())
                .put("source", source)
                .put("apps", apps)
                .put("close", close));
        Set<String> moving = moving();
        moving.addAll(transfersIn(answer));
        store.edit().putStringSet("moving", moving).apply();
    }

    private Set<String> moving() {
        return new HashSet<>(store.getStringSet("moving", Set.of()));
    }

    /** Checks on dollars that are on their way between two blockchains. */
    private void follow() throws IOException, JSONException {
        for (String transfer : moving()) {
            String answer = post("/api/arrive", new JSONObject().put("transfer", transfer));
            if (answer.isBlank()) continue; // still on its way
            Set<String> moving = moving();
            moving.remove(transfer);
            moving.addAll(transfersIn(answer));
            store.edit().putStringSet("moving", moving).apply();
        }
    }

    private static List<String> transfersIn(String answer) throws IOException, JSONException {
        List<String> found = new ArrayList<>();
        for (String line : answer.split("\n")) {
            if (line.isBlank()) continue;
            JSONObject step = new JSONObject(line);
            if (step.getString("type").equals("stopped")) throw new IOException(step.getString("reason"));
            if (step.getString("type").equals("moving")) found.add(step.getString("transfer"));
        }
        return found;
    }

    /** Asks Seabe which apps used lately are AI chats, so that tokens are counted there. */
    private void findAssistants(LocalDate today) throws IOException, JSONException {
        Usage usage = new Usage(context);
        if (!usage.isAllowed()) return;
        Set<String> asked = new HashSet<>(store.getStringSet("asked", Set.of()));
        JSONArray fresh = new JSONArray();
        for (LocalDate day : List.of(today.minusDays(1), today)) {
            JSONArray apps = usage.on(day);
            for (int i = 0; i < apps.length(); i++) {
                String id = apps.getJSONObject(i).optString("storeId");
                if (id.isEmpty() || !asked.add(id)) continue;
                fresh.put(new JSONObject().put("app", apps.getJSONObject(i).getString("app")).put("id", id));
            }
        }
        if (fresh.length() == 0) return;
        JSONArray ids = new JSONObject(post("/api/assistants", new JSONObject().put("apps", fresh)))
                .getJSONArray("ids");
        Set<String> found = new HashSet<>();
        for (int i = 0; i < ids.length(); i++) found.add(ids.getString(i));
        TokenReader.countAlsoIn(context, found);
        store.edit().putStringSet("asked", asked).apply();
    }

    private String post(String path, JSONObject body) throws IOException, JSONException {
        HttpURLConnection to = (HttpURLConnection) URI.create(seabe + path).toURL().openConnection();
        try {
            to.setRequestMethod("POST");
            to.setDoOutput(true);
            to.setConnectTimeout(20_000);
            to.setReadTimeout(PATIENCE_MS);
            to.setRequestProperty("content-type", "application/json");
            to.setRequestProperty("authorization", "Bearer " + store.getString("key", ""));
            to.getOutputStream().write(body.toString().getBytes(StandardCharsets.UTF_8));
            int status = to.getResponseCode();
            if (status == 401) {
                // Switched off by the person, so there is nothing left to do here.
                store.edit().clear().apply();
                throw new IOException("This phone was switched off in Seabe.");
            }
            if (status != 200) throw new IOException("Seabe didn’t take this phone’s report. It will try again.");
            try (InputStream in = to.getInputStream()) {
                return Text.of(in);
            }
        } finally {
            to.disconnect();
        }
    }
}
