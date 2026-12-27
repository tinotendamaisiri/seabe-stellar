import { notFound } from "next/navigation";
import { TipForm } from "@/components/TipForm";
import { takesCards } from "@/lib/cards";
import { dollarRates } from "@/lib/rates";
import { distance } from "@/lib/tables";
import { readWorkers, workersOn } from "@/lib/workers";

/** What a client sees after scanning a worker's code. */
export default async function TipPage({ params }: { params: Promise<{ address: string }> }) {
  const [worker] = await readWorkers([(await params).address]).catch(() => []);
  if (!worker) notFound();
  const [street, rates] = await Promise.all([workersOn(worker.street), dollarRates()]);
  const team = street.filter((w) => w.address !== worker.address && distance(w.place, worker.place) === 0);
  const { address, name, work, place, currency } = worker;
  return (
    <TipForm
      worker={{ address, name, work, spot: place.spot }}
      team={team.map((w) => ({ address: w.address, name: w.name }))}
      currency={currency}
      rates={rates}
      takesCards={takesCards()}
      // Someone's own account has no street that strangers may look at.
      street={worker.kind ? undefined : worker.street}
    />
  );
}
