import { suggest } from "@/lib/requests";
import { suggestShares } from "@/lib/shelf";

/** Companies whose shares the agents can buy. */
export const GET = (request: Request) =>
  suggest(request, async (typed) =>
    (await suggestShares(typed)).map(({ id, name }) => ({ text: name, note: id })),
  );
