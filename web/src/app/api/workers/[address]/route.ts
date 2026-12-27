import { save } from "@/lib/locker";
import { onOwnDevice, Profile, respond } from "@/lib/requests";
import { readPrivate } from "@/lib/workers";

type Context = { params: Promise<{ address: string }> };

/** What only this worker may see. */
export const GET = (request: Request, { params }: Context) =>
  respond(async () => readPrivate(await onOwnDevice(request, (await params).address)));

/** Changes what the agent works towards and whom it may meet. */
export const PATCH = (request: Request, { params }: Context) =>
  respond(async () => {
    const worker = await onOwnDevice(request, (await params).address);
    const changes = Profile.pick({ goals: true, reach: true }).parse(await request.json());
    await save([{ kind: "worker", about: worker.address, value: { ...worker, ...changes } }]);
    return {};
  });
