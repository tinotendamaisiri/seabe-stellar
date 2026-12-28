import { type Address, isAddress } from "viem";
import { type ChainId, CHAINS } from "@/lib/chains";
import { BadRequest } from "@/lib/errors";
import { onOwnDevice, respond } from "@/lib/requests";
import { termsFor } from "@/lib/route";

type Context = { params: Promise<{ address: string }> };

/** What this worker's device needs to know before it signs their rules for other chains. */
export const GET = (request: Request, { params }: Context) =>
  respond(async () => {
    const { address } = await onOwnDevice(request, (await params).address);
    const { searchParams } = new URL(request.url);
    const at = searchParams.get("at") ?? "";
    if (!isAddress(at)) throw new BadRequest("Not an Ethereum address");
    const way = searchParams.get("way");
    if (way !== null && !(way in CHAINS)) throw new BadRequest("Seabe doesn’t know that way");
    return termsFor(address, at as Address, way ? [way as ChainId] : undefined);
  });
