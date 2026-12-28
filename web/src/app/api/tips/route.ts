import { BadRequest } from "@/lib/errors";
import { payOut } from "@/lib/payout";
import { respond, TipBody } from "@/lib/requests";
import { readWorkers } from "@/lib/workers";

/** Pays a tip with the test card, straight into the workers' accounts. */
export const POST = (request: Request) =>
  respond(async () => {
    const { workers, dollars } = TipBody.parse(await request.json());
    const known = await readWorkers([...new Set(workers)]);
    if (known.length === 0) throw new BadRequest("Nobody works here under that address.", 404);
    return { url: await payOut(known.map((w) => w.address), dollars) };
  });
