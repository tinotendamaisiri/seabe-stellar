package app.seabe;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import java.io.BufferedInputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.HashSet;
import java.util.Set;

/**
 * Which texts have been on the screen, so that none counts twice. It keeps a
 * fingerprint of each, mixed with a random key of this phone, not the words.
 */
final class SeenTexts {
    private static final int MOST = 200_000;

    private final File file;
    private final byte[] key;
    private final Set<Long> seen = new HashSet<>();

    SeenTexts(Context context) {
        file = new File(context.getNoBackupFilesDir(), "seen");
        SharedPreferences store = context.getSharedPreferences("seen", Context.MODE_PRIVATE);
        String saved = store.getString("key", null);
        if (saved == null) {
            byte[] fresh = new byte[32];
            new SecureRandom().nextBytes(fresh);
            saved = Base64.encodeToString(fresh, Base64.NO_WRAP);
            store.edit().putString("key", saved).apply();
        }
        key = Base64.decode(saved, Base64.NO_WRAP);
        if (!file.exists()) return;
        try (DataInputStream in = new DataInputStream(
                new BufferedInputStream(new FileInputStream(file)))) {
            for (long left = file.length() / 8; left > 0; left--) seen.add(in.readLong());
        } catch (IOException unreadable) {
            // Then we start again with what we could read.
        }
    }

    /** Remembers a text. Returns false if it was already known. */
    boolean add(String text) {
        long print = fingerprint(text);
        if (!seen.add(print)) return false;
        boolean full = seen.size() > MOST;
        if (full) {
            seen.clear();
            seen.add(print);
        }
        try (DataOutputStream out = new DataOutputStream(new FileOutputStream(file, !full))) {
            out.writeLong(print);
        } catch (IOException noSpace) {
            // It is still known until the phone restarts.
        }
        return true;
    }

    private long fingerprint(String text) {
        try {
            MessageDigest sha = MessageDigest.getInstance("SHA-256");
            sha.update(key);
            return ByteBuffer.wrap(sha.digest(text.getBytes(StandardCharsets.UTF_8))).getLong();
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
