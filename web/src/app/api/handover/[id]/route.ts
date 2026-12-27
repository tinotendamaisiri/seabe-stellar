import { BadRequest } from "@/lib/errors";
import { recall, save } from "@/lib/locker";
import { respond } from "@/lib/requests";

type Context = { params: Promise<{ id: string }> };

/** Gives the locked key to the device that scanned the code, and to nobody after it. */
export const POST = (_: Request, { params }: Context) =>
  respond(async () => {
    const { id } = await params;
    const [held] = await recall<{ sealed: string; until: number }>("handover", [id]);
    if (!held || held.until < Date.now()) {
      throw new BadRequest("This code was used or is too old. Make a new one on your other device.", 410);
    }
    await save([{ kind: "handover", about: id, value: { sealed: "", until: 0 } }]);
    return { sealed: held.sealed };
  });
