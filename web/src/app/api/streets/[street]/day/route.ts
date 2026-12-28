import { count } from "@/lib/allowance";
import { endDay } from "@/lib/meeting";
import { isOurs, respond, StreetId } from "@/lib/requests";
import { stream } from "@/lib/stream";

/** A long talk between eight agents takes a few minutes. */
export const maxDuration = 300;

type Context = { params: Promise<{ street: string }> };

/** Ends the day on a street that someone made up. */
export async function POST(request: Request, { params }: Context) {
  const street = StreetId.safeParse((await params).street);
  if (!street.success) return respond(async () => StreetId.parse(null));
  try {
    await count(request, "clock-out", street.data);
    // Only our own test sets the least that everyone has to put in.
    const least = Number(new URL(request.url).searchParams.get("least"));
    return stream(endDay(street.data, undefined, isOurs(request) && least > 0 ? least : undefined));
  } catch (error) {
    return respond(() => Promise.reject(error));
  }
}
