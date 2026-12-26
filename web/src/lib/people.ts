/** The demo family. Each has their own key, limit and shares, and can shop anywhere. */
export const PEOPLE = { mom: "Mom", you: "You", dad: "Dad" } as const;

export type Person = keyof typeof PEOPLE;
export const PERSON_IDS = Object.keys(PEOPLE) as Person[];
