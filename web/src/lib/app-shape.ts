import { z } from "zod";
import { BYTES } from "./minutes";

/** What identifies an app, a website or an AI tool. */
export const AppShape = z.object({
  /** Its name, or a website's address without the page. */
  app: z.string().trim().min(1).max(80),
  /** A phone's or a Mac's own name for it, such as com.example.app. */
  storeId: z.string().regex(/^[\w.-]+$/).max(150).optional(),
  models: z.array(z.string().max(80)).max(8).optional(),
});

export const SeenShape = AppShape.extend({
  /** When it was in front: one bit for each minute of the day, in base64. */
  minutes: z
    .string()
    .max(240)
    .transform((text) => new Uint8Array(Buffer.from(text, "base64")))
    .refine((bits) => bits.length === BYTES)
    .optional(),
  tokens: z.number().int().min(1).max(1_000_000_000).optional(),
}).refine((seen) => seen.minutes || seen.tokens, "It needs minutes or tokens.");
