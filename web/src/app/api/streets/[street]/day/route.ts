import { endDay } from "@/lib/meeting";
import { respond, StreetId } from "@/lib/requests";
import { stream } from "@/lib/stream";

/** A long talk between eight agents takes a few minutes. */
export const maxDuration = 300;

type Context = { params: Promise<{ street: string }> };

/** Ends the day on a street that someone made up. */
export async function POST(_: Request, { params }: Context) {
  const street = StreetId.safeParse((await params).street);
  if (!street.success) return respond(async () => StreetId.parse(null));
  return stream(endDay(street.data));
}
