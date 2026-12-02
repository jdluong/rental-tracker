import { z } from "zod";
import { freewayLabel, freewayRefSchema, type FreewayRef } from "./freeways";

/**
 * Destinations (D1–D13): places the two users go often, shared by both and by every collection.
 */

export interface Destination {
  id: string;
  name: string;
  /** Concrete: a fixed place (D4). Freeway: a different entrance per listing (D6), so no location. */
  kind: "concrete" | "fuzzy" | "freeway";
  /** A freeway destination's freeway and direction (D6). */
  freeway: FreewayRef | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  /** The place type the search gave it, e.g. "grocery_store". */
  category: string | null;
  /** Google's place id, when it was found through Google (D15). */
  placeId: string | null;
}

/** A place search result, ready to save as a concrete destination (D4). */
export interface PlaceResult {
  /** The search provider's id; only used to tell results apart. */
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  category: string | null;
  /** Google's place id; null for OpenStreetMap results. */
  googlePlaceId: string | null;
}

export interface Bounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

/** Where a search should prefer results: near the selected listing, else in the map's view (D11). */
export type SearchBias = { center: { lat: number; lng: number } } | { bounds: Bounds };

export const destinationNameSchema = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(120, "Name is too long (120 characters max)");

export const newDestinationSchema = z.object({
  name: destinationNameSchema,
  address: z.string().trim().max(300).min(1, "Address is required"),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  category: z
    .string()
    .trim()
    .max(60)
    .nullish()
    .transform((c) => c || null),
  placeId: z
    .string()
    .trim()
    .max(300)
    .nullish()
    .transform((p) => p || null),
});
export type NewDestination = z.output<typeof newDestinationSchema>;

/** A freeway destination (D6), e.g. "405 N": its address is the spelled-out freeway, "I-405 South". */
export const newFreewayDestinationSchema = z.object({
  name: destinationNameSchema,
  freeway: freewayRefSchema,
});
export type NewFreewayDestination = z.output<typeof newFreewayDestinationSchema>;

/**
 * Whether routes can go to a destination: a fixed place, or a freeway, whose entrance is found per
 * listing (D6).
 */
export const isRoutable = (d: Pick<Destination, "kind" | "lat" | "lng">) =>
  d.kind === "freeway" || (d.lat !== null && d.lng !== null);

/** Whether a freeway option is already saved, so it isn't offered twice (D6). */
export function isFreewaySaved(f: Pick<FreewayRef, "number" | "direction">, saved: Destination[]): boolean {
  return saved.some((d) => d.freeway?.number === f.number && d.freeway.direction === f.direction);
}

const latLngSchema = z.object({ lat: z.number().min(-90).max(90), lng: z.number().finite() });
export const searchBiasSchema = z.union([
  z.object({ center: latLngSchema }),
  z.object({
    bounds: z.object({
      south: z.number().finite(),
      west: z.number().finite(),
      north: z.number().finite(),
      east: z.number().finite(),
    }),
  }),
]);

/** "grocery_store" → "Grocery store". */
export function categoryText(category: string | null): string {
  if (!category) return "";
  const words = category.replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Whether a search result is already saved, so it isn't offered twice. */
export function isSaved(place: Pick<PlaceResult, "name" | "address">, saved: Destination[]): boolean {
  const norm = (s: string | null) => (s ?? "").trim().toLowerCase();
  return saved.some((d) => norm(d.name) === norm(place.name) && norm(d.address) === norm(place.address));
}

/**
 * D11 "Filter saved…": the saved destinations whose name, address or category (as Google's type,
 * e.g. "grocery_store", or as shown, "Grocery store") contain every word typed, ignoring case.
 */
export function filterDestinations(destinations: Destination[], query: string): Destination[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return destinations;
  return destinations.filter((d) => {
    const text = [d.name, d.address, d.category, categoryText(d.category)].join(" ").toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/**
 * A Google Maps link for a destination (D15). Maps URLs are plain links: no API key, no charge.
 * With a place id it opens that exact place; otherwise Google searches for the name and address.
 */
export function googleMapsUrl(
  d: Pick<Destination, "name" | "address" | "lat" | "lng" | "placeId"> & { freeway?: FreewayRef | null },
): string {
  const url = new URL("https://www.google.com/maps/search/");
  url.searchParams.set("api", "1");
  // D6: a freeway has no one place; Google searches for it by name.
  if (d.freeway) {
    url.searchParams.set("query", freewayLabel(d.freeway));
    return url.toString();
  }
  const query = d.address ? (d.address.startsWith(d.name) ? d.address : `${d.name}, ${d.address}`) : null;
  url.searchParams.set("query", query ?? (d.lat !== null && d.lng !== null ? `${d.lat},${d.lng}` : d.name));
  if (d.placeId) url.searchParams.set("query_place_id", d.placeId);
  return url.toString();
}

// ---------- search bias ----------

/** How far around the selected listing a search prefers results. */
export const LISTING_BIAS_RADIUS_M = 15_000;
/** Google allows a bias circle of at most 50 km. */
const MAX_RADIUS_M = 50_000;

const clampLat = (lat: number) => Math.max(-90, Math.min(90, lat));
/** Leaflet reports longitudes past ±180 when the world wraps; bring them back. */
const wrapLng = (lng: number) => (lng >= -180 && lng <= 180 ? lng : ((((lng + 180) % 360) + 360) % 360) - 180);

/**
 * A map view as a usable rectangle, or null when it's too wide to mean anything (e.g. the whole
 * world). Longitudes are wrapped to ±180; a view across the antimeridian has west > east.
 */
export function normalizeBounds(b: Bounds): Bounds | null {
  const span = b.east - b.west;
  if (!(span > 0) || span >= 180) return null;
  const south = clampLat(Math.min(b.south, b.north));
  const north = clampLat(Math.max(b.south, b.north));
  if (north <= south) return null;
  return { south, north, west: wrapLng(b.west), east: wrapLng(b.east) };
}

/** Google Places Text Search (New) request body. */
export function textSearchBody(query: string, bias: SearchBias | null, regionCode?: string) {
  const body: Record<string, unknown> = { textQuery: query, pageSize: 5 };
  if (regionCode) body.regionCode = regionCode;
  if (bias && "center" in bias) {
    body.locationBias = {
      circle: {
        center: { latitude: bias.center.lat, longitude: wrapLng(bias.center.lng) },
        radius: Math.min(LISTING_BIAS_RADIUS_M, MAX_RADIUS_M),
      },
    };
  } else if (bias) {
    const b = normalizeBounds(bias.bounds);
    if (b) {
      body.locationBias = {
        rectangle: { low: { latitude: b.south, longitude: b.west }, high: { latitude: b.north, longitude: b.east } },
      };
    }
  }
  return body;
}

/** The fields a Text Search returns; Google bills by the fields asked for. */
export const TEXT_SEARCH_FIELD_MASK =
  "places.id,places.displayName,places.formattedAddress,places.location,places.primaryType";

const textSearchResponseSchema = z.object({
  places: z
    .array(
      z.object({
        id: z.string(),
        displayName: z.object({ text: z.string() }).optional(),
        formattedAddress: z.string().optional(),
        location: z.object({ latitude: z.number(), longitude: z.number() }).optional(),
        primaryType: z.string().optional(),
      }),
    )
    .optional(),
});

/** Google Places Text Search (New) response → results. Places without a location are skipped. */
export function parseTextSearchResponse(json: unknown): PlaceResult[] {
  const parsed = textSearchResponseSchema.safeParse(json);
  if (!parsed.success) return [];
  return (parsed.data.places ?? []).flatMap((p) => {
    if (!p.location) return [];
    const address = p.formattedAddress ?? "";
    const name = p.displayName?.text || address;
    if (!name) return [];
    return [
      {
        id: p.id,
        name,
        address: address || name,
        lat: p.location.latitude,
        lng: p.location.longitude,
        category: p.primaryType ?? null,
        googlePlaceId: p.id,
      },
    ];
  });
}

// ---------- OpenStreetMap fallback (no Google server key) ----------

/** Nominatim's `viewbox` ("west,north,east,south"), which prefers results inside it. */
export function nominatimViewbox(bias: SearchBias | null): string | null {
  if (!bias) return null;
  let b: Bounds | null;
  if ("center" in bias) {
    const d = 0.15; // about 15 km
    b = normalizeBounds({
      south: bias.center.lat - d,
      north: bias.center.lat + d,
      west: bias.center.lng - d,
      east: bias.center.lng + d,
    });
  } else {
    b = normalizeBounds(bias.bounds);
  }
  return b ? [b.west, b.north, b.east, b.south].join(",") : null;
}

const nominatimSchema = z.array(
  z.object({
    place_id: z.union([z.number(), z.string()]),
    name: z.string().optional(),
    display_name: z.string(),
    lat: z.coerce.number(),
    lon: z.coerce.number(),
    type: z.string().optional(),
  }),
);

/** Nominatim search response → results. */
export function parseNominatimResponse(json: unknown): PlaceResult[] {
  const parsed = nominatimSchema.safeParse(json);
  if (!parsed.success) return [];
  return parsed.data.map((p) => ({
    id: String(p.place_id),
    name: p.name || p.display_name.split(",")[0].trim(),
    address: p.display_name,
    lat: p.lat,
    lng: p.lon,
    category: p.type && p.type !== "yes" ? p.type : null,
    googlePlaceId: null,
  }));
}
