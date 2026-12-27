import { z } from "zod";
import { invent } from "@/lib/invent";
import { respond } from "@/lib/requests";

/** Makes up test people for a place that someone describes. Nothing is saved. */
export const POST = (request: Request) =>
  respond(async () => {
    const { description } = z
      .object({ description: z.string().trim().min(3).max(400) })
      .parse(await request.json());
    return { people: await invent(description) };
  });
