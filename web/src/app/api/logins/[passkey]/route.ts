import { recall, save } from "@/lib/locker";
import { LoginBody, provenBy, respond } from "@/lib/requests";

type Context = { params: Promise<{ passkey: string }> };

/** The account's key as this passkey locked it, or null when the passkey is the account's own. */
export const GET = (request: Request, { params }: Context) =>
  respond(async () => {
    const { passkey } = await params;
    provenBy(request, passkey);
    const [login] = await recall<{ sealed: string }>("login", [passkey]);
    return { sealed: login?.sealed ?? null };
  });

export const PUT = (request: Request, { params }: Context) =>
  respond(async () => {
    const { passkey } = await params;
    provenBy(request, passkey);
    const { sealed } = LoginBody.parse(await request.json());
    await save([{ kind: "login", about: passkey, value: { sealed } }]);
    return {};
  });
