import { z } from "zod";
import { deliver, openPayment } from "@/lib/cards";
import { BadRequest } from "@/lib/errors";
import { explorerTx } from "@/lib/explorer";
import { respond, TipBody } from "@/lib/requests";
import { readWorkers } from "@/lib/workers";

/** Opens the page where a client pays by card or Apple Pay. */
export const POST = (request: Request) =>
  respond(async () => {
    const { workers, dollars } = TipBody.parse(await request.json());
    const known = await readWorkers([...new Set(workers)]);
    if (known.length === 0) throw new BadRequest("Nobody works here under that address.", 404);
    const addresses = known.map((w) => w.address);
    const page = `${new URL(request.url).origin}/t/${addresses[0]}`;
    return { url: await openPayment(page, known.map((w) => w.name), addresses, dollars) };
  });

/** Passes on what was paid there. */
export const PUT = (request: Request) =>
  respond(async () => {
    const { id } = z.object({ id: z.string().regex(/^cs_test_\w{1,200}$/) }).parse(await request.json());
    const { dollars, hash } = await deliver(id);
    return { dollars, url: hash && explorerTx(hash) };
  });
