package app.seabe;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import java.util.Map;
import java.util.List;
import java.util.TreeMap;
import org.junit.Test;

public class SitesTest {
    @Test
    public void readsTheSiteFromAnyAddressBar() {
        assertEquals("instagram.com", Sites.siteIn("instagram.com"));
        assertEquals("instagram.com", Sites.siteIn("https://www.instagram.com/p/abc?x=1"));
        assertEquals("youtube.com", Sites.siteIn("m.youtube.com/watch"));
        assertEquals("bbc.co.uk", Sites.siteIn(" BBC.co.uk "));
        assertEquals("", Sites.siteIn("printer.local"));
        assertNull(Sites.siteIn("Search or type web address"));
        assertNull(Sites.siteIn("best running shoes"));
        assertNull(Sites.siteIn("localhost:3000"));
    }

    @Test
    public void dividesABrowsersTimeAmongItsSites() {
        List<Sites.Visit> visits = List.of(
                new Sites.Visit(5, "chrome", "a.com"),
                new Sites.Visit(20, "chrome", "b.com"),
                new Sites.Visit(25, "firefox", "c.com"),
                new Sites.Visit(30, "chrome", ""),
                new Sites.Visit(40, "chrome", "a.com"));
        Map<String, Long> spent = new TreeMap<>();
        Sites.divide(visits, "chrome", 10, 45, (site, from, to) -> spent.merge(site, to - from, Long::sum));
        assertEquals(Map.of("a.com", 15L, "b.com", 10L), spent);
        spent.clear();
        Sites.divide(visits, "opera", 10, 45, (site, from, to) -> spent.merge(site, to - from, Long::sum));
        assertEquals(Map.of(), spent);
    }
}
