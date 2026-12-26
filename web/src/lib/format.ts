/** Cents matter here, and so do parts of a cent when a balance is tiny. */
export const money = (n: number) =>
  n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: n > 0 && n < 0.1 ? 3 : 2,
  });

/** An amount as the shop charged it, in its own currency. */
export function price(amount: number, currency: string) {
  try {
    return amount.toLocaleString("en-US", { style: "currency", currency });
  } catch {
    return `${amount.toLocaleString("en-US")} ${currency}`;
  }
}

export const shares = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 4 });

/** A moment in the reader's own time zone, such as "Tuesday at 2:50 AM". */
export function when(iso: string): string {
  const at = new Date(iso);
  const day = at.toLocaleDateString("en-US", { weekday: "long" });
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${day} at ${time}`;
}
