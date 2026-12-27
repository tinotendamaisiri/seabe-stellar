import { save } from "@/lib/locker";
import { HandoverBody, onOwnDevice, respond } from "@/lib/requests";

type Context = { params: Promise<{ address: string }> };

/** Long enough to pick up the other phone. */
const MINUTES = 5;

/** Holds an account's key for another device of the same person. It is locked, and we can't open it. */
export const POST = (request: Request, { params }: Context) =>
  respond(async () => {
    await onOwnDevice(request, (await params).address);
    const { id, sealed } = HandoverBody.parse(await request.json());
    const until = Date.now() + MINUTES * 60_000;
    await save([{ kind: "handover", about: id, value: { sealed, until } }]);
    // A preview asks for a Vercel login that a phone doesn't have, so its codes lead to the main site.
    const { VERCEL_ENV, VERCEL_PROJECT_PRODUCTION_URL: main } = process.env;
    return { site: VERCEL_ENV === "preview" && main ? `https://${main}` : null };
  });
