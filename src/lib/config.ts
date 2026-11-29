/** Public (browser-visible) configuration. Read once at build time. */

export const GOOGLE_MAPS_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY ?? "";

/** Advanced markers need a Map ID. "DEMO_MAP_ID" works for development. */
export const GOOGLE_MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID";

export const MAP_PROVIDER: "google" | "osm" = GOOGLE_MAPS_KEY ? "google" : "osm";

function parseCenter(raw: string | undefined): { lat: number; lng: number } | null {
  if (!raw) return null;
  const [lat, lng] = raw.split(",").map(Number);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

const configuredCenter = parseCenter(process.env.NEXT_PUBLIC_DEFAULT_CENTER);

/** Where an empty map starts. Set NEXT_PUBLIC_DEFAULT_CENTER="37.77,-122.42" for your city. */
export const DEFAULT_CENTER = configuredCenter ?? { lat: 39.5, lng: -98.35 };
export const DEFAULT_ZOOM = configuredCenter ? 12 : 4;
