import { type Address, isAddress } from "viem";
import { BadRequest } from "@/lib/errors";
import { onOwnDevice, respond } from "@/lib/requests";
import { termsFor } from "@/lib/route";

type Context = { params: Promise<{ address: string }> };

/** What this worker's device needs to know before it signs their rules for other chains. */
export const GET = (request: Request, { params }: Context) =>
  respond(async () => {
    const { address } = await onOwnDevice(request, (await params).address);
    const at = new URL(request.url).searchParams.get("at") ?? "";
    if (!isAddress(at)) throw new BadRequest("Not an Ethereum address");
    return termsFor(address, at as Address);
  });
