package app.seabe;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.junit.Test;

public class ChatCounterTest {
    private static final String BAR = "New chat";
    private static final String ASK = "Explain how a payment channel works, for a beginner please";
    private static final String ANSWER =
            "A payment channel lets two people pay each other many times and settle once at the end.";
    private static final String OLD =
            "This is an answer from last month about something that is entirely different.";
    private static final String OLDER =
            "And this one is even older than that, from the very start of the same chat.";

    private final Set<String> seen = new HashSet<>();
    private final ChatCounter chat = new ChatCounter(seen::add);

    private long look(String draft, String... texts) {
        return chat.look(List.of(texts), draft);
    }

    /** Opens an empty chat, types the question and sends it. */
    private long ask() {
        assertEquals(0, look("", BAR));
        assertEquals(0, look(ASK, BAR));
        return look("", BAR, ASK);
    }

    @Test
    public void countsTheQuestionAndTheAnswerOnce() {
        assertEquals(ChatCounter.tokensIn(ASK), ask());
        assertEquals(ChatCounter.tokensIn(ANSWER), look("", BAR, ASK, ANSWER));
        assertEquals(0, look("", BAR, ASK, ANSWER));
        assertEquals(0, look("", BAR, ANSWER));
    }

    @Test
    public void anAnswerThatGrowsAddsUpToTheWholeAnswer() {
        ask();
        long total = 0;
        for (int end = 20; end < ANSWER.length(); end += 9) {
            total += look("", BAR, ASK, ANSWER.substring(0, end));
        }
        total += look("", BAR, ASK, ANSWER);
        long whole = ChatCounter.tokensIn(ANSWER);
        assertTrue(total + " for " + whole, Math.abs(total - whole) <= 2);
    }

    @Test
    public void readingAnOldChatCountsNothing() {
        assertEquals(0, look("", BAR, OLD));
        assertEquals(0, look("", BAR, OLDER, OLD));
        assertEquals(0, look("", BAR, OLDER));
    }

    @Test
    public void scrollingUpAfterSendingCountsNothing() {
        look("", BAR, OLD);
        look(ASK, BAR, OLD);
        assertEquals(ChatCounter.tokensIn(ASK), look("", BAR, OLD, ASK));
        assertEquals(0, look("", BAR, OLDER, OLD));
    }

    @Test
    public void switchingToAnOldChatWhileOneIsLiveCountsNothing() {
        ask();
        look("", BAR, ASK, ANSWER);
        assertEquals(0, look("", BAR, OLDER, OLD));
        assertEquals(0, look("", BAR, ASK, ANSWER));
    }

    @Test
    public void estimatesAreCloseToWhatModelsCount() {
        assertEquals(0, ChatCounter.tokensIn(""));
        assertEquals(10, ChatCounter.tokensIn("The quick brown fox jumps over the lazy dog."));
        assertEquals(4, ChatCounter.tokensIn("你好世界"));
    }
}
