import { respond, StreetId } from "@/lib/requests";
import { readStreet } from "@/lib/workers";

type Context = { params: Promise<{ street: string }> };

export const GET = (_: Request, { params }: Context) =>
  respond(async () => readStreet(StreetId.parse((await params).street)));
