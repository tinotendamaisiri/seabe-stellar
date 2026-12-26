export type Note = { en: string; sn?: string };

/**
 * The note the family member gets. Fixed wording, so the facts can't drift and
 * a Shona speaker only has to check it once.
 */
export function thanks(facts: {
  spent: string;
  shop: string;
  added: string;
  shares: string;
  company: string;
  shona: boolean;
}): Note {
  const { spent, shop, added, shares, company, shona } = facts;
  return {
    en:
      `You spent ${spent} at ${shop}. Your family added ${added}, and you now own ` +
      `${shares} more of a share in ${company}.`,
    sn: shona
      ? `Washandisa ${spent} ku ${shop}. Mhuri yako yawedzera ${added}, ` +
        `saka wawana chimwe chikamu che ${shares} cheshare re ${company}.`
      : undefined,
  };
}
