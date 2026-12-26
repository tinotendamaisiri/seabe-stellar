/** On an AI chat that the person allowed: counts, and hands over numbers only. */
{
  const LOOK_MS = 1_500;
  const ACCOUNT_MS = 10 * 60_000;

  const dayOf = (at) => new Date(at).toLocaleDateString("en-CA");
  const send = (message) => chrome.runtime.sendMessage(message).catch(() => clearInterval(looking));

  const counter = new globalThis.seabeCount.ChatCounter();
  let changed = true;
  new MutationObserver(() => {
    changed = true;
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true });
  document.addEventListener("input", () => (changed = true), true);

  function look() {
    if (!changed || document.hidden || !document.body) return;
    changed = false;
    const boxes = [...document.querySelectorAll("textarea, [contenteditable=true]")];
    const draft = boxes.map((box) => box.value ?? box.innerText).join("\n");
    const typed = new Set(draft.split("\n").map((line) => line.trim()));
    const texts = document.body.innerText
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !typed.has(line));
    const tokens = counter.look(texts, draft);
    if (tokens > 0) void send({ type: "screen", date: dayOf(Date.now()), site: location.hostname, tokens });
  }
  const looking = setInterval(look, LOOK_MS);

  async function readAccount() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const days = [yesterday, today];
    const found = await globalThis.seabeAccount(days.map(Number));
    if (!found) return;
    const tokens = Object.fromEntries(days.map((day, i) => [dayOf(day), found.tokens[i]]));
    await send({ type: "account", app: found.app, tokens });
  }
  const again = () => void readAccount().catch((error) => console.debug("Seabe:", error.message));
  again();
  setInterval(again, ACCOUNT_MS);
}
