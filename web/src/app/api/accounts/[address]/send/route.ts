import { leave, planLeaving } from "@/lib/leave";
import { LeaveBody, onOwnDevice, respond, SendBody } from "@/lib/requests";

/** Money from another chain takes about half a minute, and longer when that chain is busy. */
export const maxDuration = 300;

type Context = { params: Promise<{ address: string }> };

/** Works out what someone's device has to sign to send their money to another wallet. */
export const POST = (request: Request, { params }: Context) =>
  respond(async () => {
    const worker = await onOwnDevice(request, (await params).address);
    const { to, dollars } = SendBody.parse(await request.json());
    return planLeaving(worker, to, dollars);
  });

/** Sends what it signed. */
export const PUT = (request: Request, { params }: Context) =>
  respond(async () => {
    const worker = await onOwnDevice(request, (await params).address);
    const { ticket, ...signed } = LeaveBody.parse(await request.json());
    return leave(worker, ticket, signed);
  });
