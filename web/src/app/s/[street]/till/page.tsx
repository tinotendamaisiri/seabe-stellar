import { notFound } from "next/navigation";
import { Till } from "@/components/Till";
import { dollarRates } from "@/lib/rates";
import { StreetId } from "@/lib/requests";
import { workersOn } from "@/lib/workers";

export default async function TillPage({ params }: { params: Promise<{ street: string }> }) {
  const street = StreetId.safeParse((await params).street);
  if (!street.success) notFound();
  const [workers, rates] = await Promise.all([workersOn(street.data), dollarRates()]);
  const seen = workers.map(({ address, name, place, currency }) => ({
    ...{ address, name, currency },
    spot: place.spot || place.block || place.city,
  }));
  return <Till street={street.data} workers={seen} rates={rates} />;
}
