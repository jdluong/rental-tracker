import "server-only";
import {
  nominatimViewbox,
  parseNominatimResponse,
  parseTextSearchResponse,
  textSearchBody,
  TEXT_SEARCH_FIELD_MASK,
  type PlaceResult,
  type SearchBias,
} from "./destinations";

/**
 * Place search for destinations (D4, D11), on the server so the Google server key stays private.
 * Uses Google Places Text Search (New) when GOOGLE_MAPS_SERVER_KEY is set, else OpenStreetMap's
 * Nominatim (light personal use: at most one request per second).
 *
 * PLACES_API_BASE_URL points the Google calls at another host; only the end-to-end tests set it, to
 * a local stand-in, so they never call a paid API.
 */
export async function searchPlaces(query: string, bias: SearchBias | null): Promise<PlaceResult[]> {
  const q = query.trim().slice(0, 200);
  if (q.length < 2) return [];
  const key = process.env.GOOGLE_MAPS_SERVER_KEY;
  return key ? searchGoogle(q, bias, key) : searchNominatim(q, bias);
}

async function searchGoogle(query: string, bias: SearchBias | null, key: string): Promise<PlaceResult[]> {
  const base = process.env.PLACES_API_BASE_URL || "https://places.googleapis.com";
  const region = (process.env.NEXT_PUBLIC_REGION_CODES ?? "us").split(",")[0]?.trim() || undefined;
  const res = await fetch(`${base}/v1/places:searchText`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": TEXT_SEARCH_FIELD_MASK,
    },
    body: JSON.stringify(textSearchBody(query, bias, region)),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Place search failed (${res.status})`);
  return parseTextSearchResponse(await res.json());
}

async function searchNominatim(query: string, bias: SearchBias | null): Promise<PlaceResult[]> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "5");
  url.searchParams.set("countrycodes", process.env.GEOCODE_COUNTRY_CODES ?? "us");
  const viewbox = nominatimViewbox(bias);
  if (viewbox) url.searchParams.set("viewbox", viewbox);
  const res = await fetch(url, {
    headers: { "User-Agent": "rental-tracker/0.1 (personal, low-volume)" },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`Place search failed (${res.status})`);
  return parseNominatimResponse(await res.json());
}
