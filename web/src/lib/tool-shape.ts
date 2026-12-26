import { z } from "zod";

/** An AI tool or app, and the tokens it used on one day. */
export const ToolShape = z.object({
  app: z.string().trim().min(1).max(80),
  storeId: z.string().regex(/^[\w.]+$/).max(150).optional(),
  models: z.array(z.string().max(80)).max(8).optional(),
  units: z.number().int().min(1).max(1_000_000_000),
});
