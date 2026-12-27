import { explorerTx } from "@/lib/explorer";
import { BadRequest } from "@/lib/errors";
import { respond, TipBody } from "@/lib/requests";
import { tipByCard } from "@/lib/tips";
import { readWorkers } from "@/lib/workers";

/** Pays a tip with the test card, straight into the workers' accounts. */
export const POST = (request: Request) =>
  respond(async () => {
    const { workers, dollars } = TipBody.parse(await request.json());
    const known = await readWorkers([...new Set(workers)]);
    if (known.length === 0) throw new BadRequest("Nobody works here under that address.", 404);
    const hash = await tipByCard(known.map((w) => w.address), dollars);
    return { url: explorerTx(hash) };
  });
