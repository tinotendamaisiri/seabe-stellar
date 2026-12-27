import { suggestPlaces } from "@/lib/geography";
import { suggest } from "@/lib/requests";

export const GET = (request: Request) => suggest(request, suggestPlaces);
