/**
 * The main site's address, when this is a preview. A preview asks for a Vercel login that a phone
 * doesn't have, so every code and link meant for another device leads to the main site.
 */
export function mainSite(): string | null {
  const { VERCEL_ENV, VERCEL_PROJECT_PRODUCTION_URL: main } = process.env;
  return VERCEL_ENV === "preview" && main ? `https://${main}` : null;
}
