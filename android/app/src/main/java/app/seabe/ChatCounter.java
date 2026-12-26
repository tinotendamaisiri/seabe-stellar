package app.seabe;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Predicate;

/**
 * Estimates the AI tokens in a chat from what appears on the screen. It counts
 * the person's message and the answer once, when they are new, and leaves out
 * old chats that are only being read again.
 *
 * It knows nothing about any app's layout. A chat is a list of texts from top
 * to bottom with a box to type in, and something was sent when that box empties.
 */
final class ChatCounter {
    /** Shorter texts, such as buttons and titles, say nothing about where we are. */
    private static final int LANDMARK = 40;

    /** Remembers a text and says whether it is new. Outlives this object. */
    private final Predicate<String> remember;

    private List<String> before = new ArrayList<>();
    /** Texts of this chat that are long enough to recognise the place by. */
    private final Set<String> landmarks = new HashSet<>();
    private boolean typing;
    /** The person sent something, so what comes next is new. */
    private boolean live;

    ChatCounter(Predicate<String> remember) {
        this.remember = remember;
    }

    /**
     * Takes one look at the screen and returns the new tokens.
     *
     * @param texts what is shown, from top to bottom
     * @param draft what is in the box to type in, empty if nothing
     */
    long look(List<String> texts, String draft) {
        boolean sent = typing && draft.isBlank();
        typing = !draft.isBlank();
        if (sent) {
            live = true;
        } else if (!continues(texts)) {
            // Another chat was opened. What it shows happened earlier.
            live = false;
            landmarks.clear();
        }

        // Anything above a text we know was there before it.
        int known = -1;
        for (int i = 0; i < texts.size(); i++) {
            if (landmarks.contains(texts.get(i))) known = i;
        }
        long tokens = 0;
        for (int i = 0; i < texts.size(); i++) {
            String text = texts.get(i);
            String start = startOf(text);
            boolean isNew = remember.test(text);
            if (isNew && live && (i > known || start != null)) {
                tokens += tokensIn(text) - (start == null ? 0 : tokensIn(start));
            }
            if (text.length() >= LANDMARK) landmarks.add(text);
        }
        before = new ArrayList<>(texts);
        return tokens;
    }

    /** Whether this is still the chat we saw last time, perhaps moved a little. */
    private boolean continues(List<String> texts) {
        for (String text : texts) {
            if (text.length() < LANDMARK) continue;
            if (landmarks.contains(text) || startOf(text) != null) return true;
        }
        // An empty chat has nothing to recognise, and nothing old either.
        return landmarks.isEmpty() && live;
    }

    /** The shorter version of an answer that is still being written. */
    private String startOf(String text) {
        String best = null;
        for (String old : before) {
            if (old.length() < text.length() && old.length() >= 12 && text.startsWith(old)
                    && (best == null || old.length() > best.length())) {
                best = old;
            }
        }
        return best;
    }

    /**
     * About as many tokens as an AI model would make of this text. Models cut
     * words into pieces of around four letters in English; scripts without
     * spaces take about one per character.
     */
    static long tokensIn(String text) {
        double tokens = 0;
        int word = 0;
        for (int i = 0; i < text.length(); ) {
            int c = text.codePointAt(i);
            i += Character.charCount(c);
            if (Character.isIdeographic(c)
                    || Character.UnicodeScript.of(c) == Character.UnicodeScript.HIRAGANA
                    || Character.UnicodeScript.of(c) == Character.UnicodeScript.KATAKANA
                    || Character.UnicodeScript.of(c) == Character.UnicodeScript.HANGUL) {
                tokens += 1;
            } else if (Character.isLetterOrDigit(c)) {
                word++;
                continue;
            } else if (!Character.isWhitespace(c)) {
                tokens += 1;
            }
            tokens += pieces(word);
            word = 0;
        }
        return Math.round(tokens + pieces(word));
    }

    private static double pieces(int letters) {
        return letters == 0 ? 0 : Math.max(1, letters / 5.0);
    }
}
