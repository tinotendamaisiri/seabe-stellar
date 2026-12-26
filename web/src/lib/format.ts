/** Cents matter here, and so do parts of a cent when a balance is tiny. */
export const money = (n: number) =>
  n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: n > 0 && n < 0.1 ? 3 : 2,
  });

export const shares = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 4 });
