/** A place to pick while typing. `note` tells two of the same name apart. */
export type Suggestion = { text: string; note: string };

type Found = { name: string; country?: string; admin1?: string; feature_code: string };

const plainly = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** Cities and countries whose names begin that way, the biggest first, from https://open-meteo.com */
export async function suggestPlaces(typed: string): Promise<Suggestion[]> {
  const query = new URLSearchParams({ name: typed, count: "10", language: "en" });
  const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${query}`, {
    next: { revalidate: 86_400 },
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`Open-Meteo answered ${response.status}`);
  const { results = [] } = (await response.json()) as { results?: Found[] };
  const taken = new Set<string>();
  const places = results
    // P is a town or city, PCL a country. The rest are mountains, airports and the like.
    .filter(({ feature_code }) => /^(PPL|PCL)/.test(feature_code))
    .map(({ name, country = "", admin1 = "", feature_code }) => {
      if (feature_code.startsWith("PCL") || !country) return { text: name, note: "Country" };
      const plain = `${name}, ${country}`;
      if (taken.has(plain) && admin1) return { text: `${name} (${admin1}), ${country}`, note: "" };
      taken.add(plain);
      return { text: plain, note: admin1 === name ? "" : admin1 };
    });
  // Places that are only spelled that way in another language come last.
  const begins = ({ text }: Suggestion) => Number(plainly(text).startsWith(plainly(typed)));
  return places
    .filter(({ text }, i) => places.findIndex((p) => p.text === text) === i)
    .sort((a, b) => begins(b) - begins(a))
    .slice(0, 6);
}
