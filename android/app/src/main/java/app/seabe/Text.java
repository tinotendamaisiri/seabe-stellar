package app.seabe;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

final class Text {
    private Text() {}

    /** All of it. Phones before Android 13 can't do this on their own. */
    static String of(InputStream in) throws IOException {
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        byte[] part = new byte[8192];
        for (int n; (n = in.read(part)) > 0; ) all.write(part, 0, n);
        return new String(all.toByteArray(), StandardCharsets.UTF_8);
    }
}
