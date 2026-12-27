import { notFound } from "next/navigation";
import { Street } from "@/components/Street";
import { StreetId } from "@/lib/requests";

export default async function StreetPage({ params }: { params: Promise<{ street: string }> }) {
  const street = StreetId.safeParse((await params).street);
  if (!street.success) notFound();
  return <Street id={street.data} />;
}
