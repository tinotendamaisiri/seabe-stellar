import { useEffect } from "react";
import { server } from "@/lib/network";
import { transfersTo } from "@/lib/payments";

/** How often the page asks Stellar itself, not our server, for new payments. */
const WATCH_MS = 6000;

/** Calls `onPaid` when Stellar shows a payment to one of these workers after `ledger`. */
export function usePayments(workers: string[] | undefined, ledger = 0, onPaid: () => Promise<void>) {
  const watched = workers?.join() ?? "";
  useEffect(() => {
    if (!watched) return;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      const { sequence } = await server.getLatestLedger();
      if (sequence <= ledger) return;
      const paid = await transfersTo(watched.split(","), ledger + 1, sequence);
      if (paid.length > 0) await onPaid();
    }, WATCH_MS);
    return () => clearInterval(timer);
  }, [watched, ledger, onPaid]);
}
