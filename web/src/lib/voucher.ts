import { StrKey } from "@stellar/stellar-sdk";
import { z } from "zod";

export const KeyShape = z.string().refine((key) => StrKey.isValidEd25519PublicKey(key));

export const VoucherShape = z.object({
  key: KeyShape,
  /** Ten-millionths of a dollar, all together since the channel opened. */
  total: z.string().regex(/^\d{1,18}$/),
  signature: z.string().regex(/^[0-9a-f]{128}$/),
});
