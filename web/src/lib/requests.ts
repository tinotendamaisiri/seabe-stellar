import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { z } from "zod";
import { isOutOfCredit } from "./ai";
import { CHAINS, type ChainId } from "./chains";
import { isZone } from "./clock";
import { BadRequest } from "./errors";
import type { Suggestion } from "./geography";
import { models } from "./models";
import { NEVER } from "./rules";
import { REACHES } from "./types";
import { readWorkers, type Worker } from "./workers";

const dollars = z.number().min(0).max(1000);
const address = z.string().refine(StrKey.isValidEd25519PublicKey, "Not a Stellar account");
const text = (max: number) => z.string().trim().min(1).max(max);

export const StreetId = z.string().regex(/^[0-9a-f]{32}$/);
export const Profile = z.object({
  name: text(40),
  work: text(60),
  where: text(160),
  goals: text(800),
  reach: z.enum(REACHES),
  dailyMax: dollars,
  keep: dollars,
});
const names = z.string().trim().max(160);
const RulesBody = z
  .object({
    invest: z.enum(["all", "half", "above"]),
    above: dollars,
    dailyMax: dollars.min(0.5),
    buy: z.enum(["named", "known", "funds", "agent"]),
    companies: names,
    never: z.array(z.enum(NEVER)).max(NEVER.length),
    neverCompanies: names,
  })
  .refine(({ buy, companies }) => buy !== "named" || companies !== "", "Name at least one company.");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Not a time");
const zone = z.string().max(60).refine(isZone, "Not a time zone");
/** What a worker can change without signing anything on Stellar. */
export const Changes = Profile.pick({ goals: true, reach: true })
  .extend({
    shifts: z.array(Profile.pick({ work: true, where: true }).extend({ clockOut: time })).min(1).max(3),
    zone,
    rules: RulesBody,
    model: z.string().refine((id) => models().some((model) => model.id === id), "Not one of the AIs here"),
  })
  .partial();
const hex = z.custom<`0x${string}`>((v) => typeof v === "string" && /^0x[0-9a-fA-F]{2,200}$/.test(v), "Not hex");
const count = z.string().regex(/^\d{1,30}$/);
const evmAddress = hex.refine((v) => v.length === 42, "Not an Ethereum address");
const AbroadBody = z.object({
  address: evmAddress,
  signed: z.partialRecord(
    z.enum(Object.keys(CHAINS) as [ChainId, ...ChainId[]]),
    z.object({
      route: evmAddress,
      rules: z.object({ dailyMax: count, account: address, version: z.number().int().positive(), signature: hex }),
      allowance: z.object({ value: count, deadline: count, v: z.number(), r: hex, s: hex }),
    }),
  ),
});
/** Whether it comes from ourselves: the evening clock, or a script of ours that has the secret. */
export function isOurs(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  return Boolean(secret) && request.headers.get("authorization") === `Bearer ${secret}`;
}

export const ActionBody = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("join"),
    street: StreetId.optional(),
    samplesFor: address.optional(),
    people: z
      .array(Profile.extend({ address, clockOut: time.optional(), zone: zone.optional(), rules: RulesBody.optional() }))
      .min(1)
      .max(6),
  }),
  z.object({ kind: z.literal("limits"), address, dailyMax: dollars, keep: dollars }),
  z.object({ kind: z.literal("abroad"), address, dailyMax: dollars, keep: dollars, abroad: AbroadBody }),
  z.object({ kind: z.literal("sell"), address, ticker: text(32), shares: z.number().positive(), isAbroad: z.boolean().optional() }),
]);
export const SignedBody = z.object({
  draft: z.string(),
  entries: z.array(z.string()).min(1).max(6),
});
const sealed = z.string().regex(/^[0-9a-f]{120}$/);
export const HandoverBody = z.object({ id: z.string().regex(/^[0-9a-f]{32}$/), sealed });
export const LoginBody = z.object({ sealed });
export const TipBody = z.object({
  workers: z.array(address).min(1).max(20),
  dollars: z.number().min(0.01).max(500),
});

export const SendBody = z.object({ to: address, dollars: z.number().min(0.01).max(1000).multipleOf(0.01) });
export const LeaveBody = z.object({
  ticket: z.string().max(20_000),
  signature: z.string().max(200).optional(),
  signatures: z.array(hex).max(4),
});

/** Runs a request and turns whatever goes wrong into a plain sentence. */
export async function respond(run: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await run(), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof z.ZodError) {
      const [{ path, message }] = error.issues;
      return Response.json({ error: `${path.join(" ")}: ${message}` }, { status: 400 });
    }
    if (error instanceof BadRequest) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error(error);
    return Response.json({ error: apology(error) }, { status: 500 });
  }
}

export const apology = (error: unknown): string =>
  isOutOfCredit(error)
    ? "The agents have used up their AI credit, so they can’t think right now."
    : "Something went wrong on our side. Please try again.";

const SIGNATURE_SECONDS = 600;

/**
 * Refuses a request that doesn't come from whoever holds the key of this
 * address. They prove it by signing the time with that key, which they never send.
 */
export function provenBy(request: Request, address: string): void {
  const [time, signature] = (request.headers.get("x-seabe-signature") ?? "").split(".");
  const age = Math.abs(Date.now() / 1000 - Number(time));
  const isValid =
    StrKey.isValidEd25519PublicKey(address) &&
    Boolean(signature) &&
    age < SIGNATURE_SECONDS &&
    Keypair.fromPublicKey(address).verify(
      Buffer.from(`seabe:${address}:${time}`),
      Buffer.from(signature, "hex"),
    );
  if (!isValid) throw new BadRequest("Only this worker’s own phone can do that.", 403);
}

/** The worker whose own device sent this request. */
export async function onOwnDevice(request: Request, worker: string): Promise<Worker> {
  provenBy(request, worker);
  return findWorker(worker);
}

export async function findWorker(address: string): Promise<Worker> {
  const [worker] = await readWorkers([address]);
  if (!worker) throw new BadRequest("Nobody works here under that address.", 404);
  return worker;
}

/** What fits the letters typed so far. The same letters get the same answer, so it is kept for a day. */
export async function suggest(
  request: Request,
  find: (typed: string) => Promise<Suggestion[]>,
): Promise<Response> {
  const typed = (new URL(request.url).searchParams.get("q") ?? "").trim().toLowerCase().slice(0, 60);
  try {
    const found = typed.length < 2 ? [] : await find(typed);
    return Response.json(found, { headers: { "cache-control": "public, max-age=3600, s-maxage=86400" } });
  } catch (error) {
    // Nobody needs a suggestion to go on: they can type the whole name.
    console.error(error);
    return Response.json([], { headers: { "cache-control": "no-store" } });
  }
}
