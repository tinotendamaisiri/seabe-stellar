/**
 * Estimates the AI tokens in a chat from the text on the page, for any AI chat.
 * The same method as the Android app's ChatCounter: it counts the question and
 * the answer once, when they are new, and leaves out old chats.
 */
{
  /** Shorter texts, such as buttons and titles, say nothing about where we are. */
  const LANDMARK = 40;

  /** Scripts without spaces take about one token per character, others one per four or five letters. */
  const tokensIn = (text) => {
    let tokens = 0;
    for (const [piece] of text.matchAll(/[\p{Ideographic}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]|((?![\p{Ideographic}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}])[\p{L}\p{N}])+|[^\p{L}\p{N}\s]/gu)) {
      tokens += Math.max(1, /[\p{L}\p{N}]/u.test(piece) ? piece.length / 5 : 1);
    }
    return Math.round(tokens);
  };

  class ChatCounter {
    #before = [];
    #landmarks = new Set();
    #known = new Set();
    #typing = false;
    #live = false;

    /** One look at the page: what it shows, and what is in the box to type in. */
    look(texts, draft) {
      const sent = this.#typing && !draft.trim();
      this.#typing = Boolean(draft.trim());
      if (sent) this.#live = true;
      else if (!this.#continues(texts)) {
        // Another chat was opened. What it shows happened earlier.
        this.#live = false;
        this.#landmarks.clear();
      }
      const lastKnown = texts.findLastIndex((text) => this.#landmarks.has(text));
      let tokens = 0;
      texts.forEach((text, i) => {
        const start = this.#startOf(text);
        const isNew = !this.#known.has(text);
        this.#known.add(text);
        if (isNew && this.#live && (i > lastKnown || start)) {
          tokens += tokensIn(text) - (start ? tokensIn(start) : 0);
        }
        if (text.length >= LANDMARK) this.#landmarks.add(text);
      });
      this.#before = texts;
      return tokens;
    }

    #continues(texts) {
      const long = texts.filter((text) => text.length >= LANDMARK);
      if (long.some((text) => this.#landmarks.has(text) || this.#startOf(text))) return true;
      return this.#landmarks.size === 0 && this.#live;
    }

    /** The shorter version of an answer that is still being written. */
    #startOf(text) {
      return this.#before
        .filter((old) => old.length >= 12 && old.length < text.length && text.startsWith(old))
        .reduce((best, old) => (old.length > best.length ? old : best), "");
    }
  }

  globalThis.seabeCount = { tokensIn, ChatCounter };
}
