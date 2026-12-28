import { showUsd } from "./money";
import type { Bought, MeetingView } from "./types";

/** Everyone in a purchase has an even part in what Stellar charged for it. */
export const feeEach = ({ fee, parts }: Bought): number | undefined => (fee === undefined ? undefined : fee / parts.length);

/** What purchases cost one person, and what Seabe paid for them. Undefined where an older record doesn't say. */
type Paid = { taken?: number; bySeabe?: number };

const add = (a?: number, b?: number) => (a === undefined || b === undefined ? undefined : a + b);

/** The broker asks nothing for a purchase, so only the way to Stellar takes something. */
export function feesFor(me: string, evenings: Pick<MeetingView, "bought" | "trips">[]): Paid {
  let paid: Paid = { taken: 0, bySeabe: 0 };
  for (const { bought, trips = [] } of evenings) {
    if (!bought?.parts.some(({ who }) => who === me)) continue;
    paid = { ...paid, bySeabe: add(paid.bySeabe, feeEach(bought)) };
    for (const { fees } of trips.filter(({ who, landed }) => who === me && landed)) {
      paid = {
        taken: add(paid.taken, fees?.taken),
        bySeabe: add(paid.bySeabe, fees && fees.sending + fees.message + fees.receiving),
      };
    }
  }
  return paid;
}

/** Fees here are often far below a cent, and rounding them to nothing would hide them. */
export const showTiny = (dollars: number): string =>
  dollars > 0 && dollars < 0.01
    ? `$${dollars.toLocaleString("en-US", { maximumSignificantDigits: 2, maximumFractionDigits: 20 })}`
    : showUsd(dollars);

export const inWords = ({ taken, bySeabe }: Paid): string =>
  [
    `Your fees: ${taken === undefined ? "less than $0.01" : showTiny(taken)}.`,
    ...(bySeabe ? [`Seabe paid the network, ${showTiny(bySeabe)}.`] : []),
  ].join(" ");
