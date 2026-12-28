import { count } from "@/lib/allowance";
import { ActionBody, respond, SignedBody } from "@/lib/requests";
import { carryOut, prepare } from "@/lib/sign";

export const maxDuration = 60;

/** Works out what a worker's device has to sign. */
export const POST = (request: Request) =>
  respond(async () => {
    const action = ActionBody.parse(await request.json());
    // Samples come with a clock-out, which is counted already.
    if (action.kind === "join" && !action.samplesFor) await count(request, "account");
    return prepare(action);
  });

/** Sends what it signed. */
export const PUT = (request: Request) =>
  respond(async () => {
    const { draft, entries } = SignedBody.parse(await request.json());
    return { hash: await carryOut(draft, entries) };
  });
