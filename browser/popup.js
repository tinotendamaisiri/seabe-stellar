const main = document.querySelector("main");

function add(parent, tag, text, onClick) {
  const element = parent.appendChild(document.createElement(tag));
  element.textContent = text;
  if (onClick) element.addEventListener("click", onClick);
  return element;
}

const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

async function show() {
  const day = await chrome.runtime.sendMessage({ type: "overview" });
  main.replaceChildren();
  add(main, "h1", "Today in this browser");
  if (!day.connected) add(main, "p", "Open Seabe in this browser and press “Connect this browser”.");
  if (day.problem) add(main, "p", day.problem).className = "problem";

  const tokens = Object.entries(day.tokens).filter(([, count]) => count > 0);
  const list = add(main, "ul", "");
  for (const [app, count] of tokens) add(add(list, "li", ""), "span", `${app}, about ${plural(count, "token")}`);
  for (const { site, count } of day.sites.slice(0, 8)) {
    const row = add(list, "li", "");
    add(row, "span", `${site}, ${plural(count, "minute")}`);
    add(row, "button", "Don’t count", () => set(site, true));
  }
  if (tokens.length + day.sites.length === 0) add(main, "p", "Nothing yet.");

  for (const site of day.offers) {
    const offer = add(main, "section", "");
    add(offer, "h2", `Count your tokens on ${site}`);
    add(
      offer,
      "p",
      "Seabe reads the chats that you see here, or today’s chats in your account, on this " +
        "computer. It counts them and keeps the number. Your chats and your sign-in are never sent.",
    );
    add(offer, "button", "Allow", async () => {
      if (await chrome.permissions.request({ origins: [`https://${site}/*`] })) await show();
    });
  }

  if (day.skip.length > 0) {
    const skipped = add(main, "section", "");
    add(skipped, "h2", "Not counted");
    const names = add(skipped, "ul", "");
    for (const site of day.skip) {
      const row = add(names, "li", "");
      add(row, "span", site);
      add(row, "button", "Count again", () => set(site, false));
    }
  }
  add(main, "p", "Seabe gets the names of sites you use for five minutes or more, and the minutes. It never gets the pages.");
}

async function set(site, on) {
  await chrome.runtime.sendMessage({ type: "skip", site, on });
  await show();
}

await show();
