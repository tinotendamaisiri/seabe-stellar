import { headers } from "next/headers";

const seen = new Map<string, number[]>();

/**
 * A light brake on one visitor hammering the demo. It lives in one server's
 * memory; the hard stop on cost is the spending limit on the AI Gateway.
 */
export async function tooMany(action: string, max: number, minutes: number): Promise<boolean> {
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0] ?? "local";
  const key = `${action}:${ip}`;
  const since = Date.now() - minutes * 60_000;
  const recent = (seen.get(key) ?? []).filter((t) => t > since);
  if (recent.length >= max) return true;
  seen.set(key, [...recent, Date.now()]);
  if (seen.size > 5000) seen.clear();
  return false;
}

export const slowDown = () =>
  Response.json({ error: "That's a lot of tries. Please wait a few minutes." }, { status: 429 });
