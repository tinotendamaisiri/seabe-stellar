import { dayName, recallList } from "@/lib/locker";
import { endDay } from "@/lib/meeting";
import { BadRequest } from "@/lib/errors";
import { respond } from "@/lib/requests";

export const maxDuration = 300;

/** Starts no new street after this long, so that the last one can finish. */
const LAST_START_MS = 120_000;
/** The network shows payments of the last seven days. */
const DAYS = 7;

/**
 * Ends the day on every street by itself. Vercel calls this once a day, as set
 * in vercel.json, with the secret only it and we know.
 */
export const GET = (request: Request) =>
  respond(async () => {
    const secret = process.env.CRON_SECRET;
    if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
      throw new BadRequest("Only the evening clock can do that.", 403);
    }
    const started = Date.now();
    const days = Array.from({ length: DAYS }, (_, daysAgo) => dayName(daysAgo));
    const lists = await Promise.all(days.map((day) => recallList<string>("streets", day)));
    const streets = [...new Set(lists.flat())];
    let ended = 0;
    for (const street of streets) {
      if (Date.now() - started > LAST_START_MS) break;
      for await (const step of endDay(street)) void step;
      ended++;
    }
    return { ended, streets: streets.length };
  });
