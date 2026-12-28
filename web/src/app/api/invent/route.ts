import { z } from "zod";
import { count } from "@/lib/allowance";
import { invent, inventCrews } from "@/lib/invent";
import { respond } from "@/lib/requests";

/** Makes up test people for a place that someone describes. Nothing is saved. */
export const POST = (request: Request) =>
  respond(async () => {
    const wish = z
      .union([
        z.object({ description: z.string().trim().min(3).max(400) }),
        // Groups to meet someone with this job, in one place or anywhere.
        z.object({ company: z.string().max(200), place: z.string().max(200) }),
      ])
      .parse(await request.json());
    await count(request, "company");
    const people = "company" in wish ? inventCrews(wish.company, wish.place) : invent(wish.description);
    return { people: await people };
  });
