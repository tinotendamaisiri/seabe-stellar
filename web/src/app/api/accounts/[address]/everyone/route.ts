import { readProof } from "@/lib/proof";
import { onOwnDevice, respond } from "@/lib/requests";

type Context = { params: Promise<{ address: string }> };

/** What everybody has been investing in, for anyone with an account. With ?brief, only the shares. */
export const GET = (request: Request, { params }: Context) =>
  respond(async () => {
    await onOwnDevice(request, (await params).address);
    const proof = await readProof();
    return new URL(request.url).searchParams.has("brief") ? { shares: proof.shares.slice(0, 5) } : proof;
  });
