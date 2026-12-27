import { ActionBody, respond, SignedBody } from "@/lib/requests";
import { carryOut, prepare } from "@/lib/sign";

export const maxDuration = 60;

/** Works out what a worker's device has to sign. */
export const POST = (request: Request) =>
  respond(async () => prepare(ActionBody.parse(await request.json())));

/** Sends what it signed. */
export const PUT = (request: Request) =>
  respond(async () => {
    const { draft, entries } = SignedBody.parse(await request.json());
    return { hash: await carryOut(draft, entries) };
  });
