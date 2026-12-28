import { readOwn, readProof } from "@/lib/proof";
import { onOwnDevice, respond } from "@/lib/requests";

type Context = { params: Promise<{ address: string }> };

/** What everybody has been investing in, for anyone with an account. With ?brief, only the shares. */
export const GET = (request: Request, { params }: Context) =>
  respond(async () => {
    const worker = await onOwnDevice(request, (await params).address);
    if (new URL(request.url).searchParams.has("brief")) return { shares: (await readProof()).shares.slice(0, 5) };
    const [proof, own] = await Promise.all([readProof(), readOwn(worker)]);
    return { ...proof, own };
  });
