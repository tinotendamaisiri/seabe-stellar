/** On Seabe's own page: says that the add-on is here, and takes its key. */
document.documentElement.dataset.seabeBrowser = "1";

window.addEventListener("message", ({ source, origin, data }) => {
  if (source !== window || origin !== location.origin || typeof data?.seabeKey !== "string") return;
  void chrome.runtime.sendMessage({ type: "connect", site: origin, key: data.seabeKey });
});
