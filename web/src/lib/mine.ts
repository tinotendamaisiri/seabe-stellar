/** Where a device keeps who is logged in: an address, or empty after logging out. */
export const MINE = "seabe-mine";
/** The accounts that were opened on a device, the last one first. */
export const ACCOUNTS = "seabe-accounts";

/**
 * Runs before the front page is drawn, so that whoever is logged in lands on
 * their own page without seeing it flash by. Links such as /#how still work.
 */
export const TO_MY_PAGE = `if (!location.hash) {
  const mine = localStorage.getItem("${MINE}")
    ?? JSON.parse(localStorage.getItem("${ACCOUNTS}") ?? "[]")[0]?.address;
  if (mine) location.replace("/w/" + mine);
}`;
