package app.seabe;

import android.content.Context;
import java.io.BufferedWriter;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Which website a browser showed, and from when. Only the site's name is kept,
 * never the page. Together with the time the browser was in front, that says how
 * long each site was used.
 */
final class Sites {
    private static final long KEPT_MS = 9 * 24 * 60 * 60 * 1000L;
    /** What an address bar shows: a site's name, perhaps with a page after it. */
    private static final Pattern ADDRESS = Pattern.compile(
            "^(?:https?://)?((?:[\\p{L}\\p{N}-]+\\.)+\\p{L}{2,})(?::\\d+)?(?:[/?#].*)?$");
    private static final Pattern LOCAL = Pattern.compile(".*\\.(local|internal|lan|home|corp|test)$");

    /** One site in one browser, until the next one. An empty site is none. */
    record Visit(long at, String browser, String site) {}

    interface Time {
        void spent(String site, long from, long to);
    }

    private final File file;

    Sites(Context context) {
        file = new File(context.getNoBackupFilesDir(), "sites");
    }

    /** The site's name in what an address bar shows, or null if it isn't an address. */
    static String siteIn(String address) {
        Matcher match = ADDRESS.matcher(address.strip().toLowerCase(Locale.ROOT));
        if (!match.matches()) return null;
        String site = match.group(1).replaceFirst("^(www|m|mobile)\\.(?=.+\\.)", "");
        return LOCAL.matcher(site).matches() ? "" : site;
    }

    void add(long at, String browser, String site) {
        try (BufferedWriter out = new BufferedWriter(new OutputStreamWriter(
                new FileOutputStream(file, true), StandardCharsets.UTF_8))) {
            out.write(at + " " + browser + " " + site + "\n");
        } catch (IOException noSpace) {
            // This visit then counts for the site before it.
        }
    }

    List<Visit> all() {
        List<Visit> visits = new ArrayList<>();
        if (!file.exists()) return visits;
        try {
            for (String line : Files.readAllLines(file.toPath(), StandardCharsets.UTF_8)) {
                String[] parts = line.split(" ", 3);
                if (parts.length == 3) visits.add(new Visit(Long.parseLong(parts[0]), parts[1], parts[2]));
            }
        } catch (IOException | NumberFormatException damaged) {
            // Then we use what we could read.
        }
        return visits;
    }

    /** Forgets what is too old to report. */
    void tidy(long now) {
        List<Visit> all = all();
        if (all.isEmpty() || all.get(0).at() > now - KEPT_MS) return;
        if (!file.delete()) return;
        for (Visit visit : all) {
            if (visit.at() > now - KEPT_MS) add(visit.at(), visit.browser(), visit.site());
        }
    }

    /** Divides the time a browser was in front among the sites it showed. */
    static void divide(List<Visit> visits, String browser, long from, long to, Time time) {
        String site = "";
        long since = from;
        for (Visit visit : visits) {
            if (!visit.browser().equals(browser) || visit.at() >= to) continue;
            if (visit.at() > since) {
                if (!site.isEmpty()) time.spent(site, since, visit.at());
                since = visit.at();
            }
            site = visit.site();
        }
        if (!site.isEmpty() && to > since) time.spent(site, since, to);
    }
}
