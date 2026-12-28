import { onOwnDevice, respond } from "@/lib/requests";
import { readAccount } from "@/lib/workers";

type Context = { params: Promise<{ address: string }> };

export const GET = (request: Request, { params }: Context) =>
  respond(async () =>
    readAccount(await onOwnDevice(request, (await params).address), new URL(request.url).searchParams.has("leaving")),
  );
