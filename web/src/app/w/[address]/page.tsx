import { StrKey } from "@stellar/stellar-sdk";
import { notFound } from "next/navigation";
import { Account } from "@/components/Account";
import { mainSite } from "@/lib/site";

/** Someone's own tipping account. What is in it loads only on a device that holds its key. */
export default async function AccountPage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  if (!StrKey.isValidEd25519PublicKey(address)) notFound();
  return <Account address={address} site={mainSite()} />;
}
