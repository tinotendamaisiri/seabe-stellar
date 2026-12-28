import { count } from "@/lib/allowance";
import { save } from "@/lib/locker";
import { Changes, onOwnDevice, respond } from "@/lib/requests";
import { withJobs } from "@/lib/places";
import { readPrivate } from "@/lib/workers";

type Context = { params: Promise<{ address: string }> };

/** What only this worker may see. */
export const GET = (request: Request, { params }: Context) =>
  respond(async () => readPrivate(await onOwnDevice(request, (await params).address)));

/** Changes what the agent works towards, whom it may meet, and the jobs of its person. */
export const PATCH = (request: Request, { params }: Context) =>
  respond(async () => {
    const worker = await onOwnDevice(request, (await params).address);
    const { shifts, ...changes } = Changes.parse(await request.json());
    if (shifts) await count(request, "job", worker.address);
    const jobs = shifts && (await withJobs(worker, shifts));
    await save([{ kind: "worker", about: worker.address, value: { ...worker, ...changes, ...jobs } }]);
    return {};
  });
