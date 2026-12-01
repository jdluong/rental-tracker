import "server-only";
import {
  COMPUTE_ROUTES_FIELD_MASK,
  computeRoutesBody,
  parseComputeRoutesResponse,
  type LatLngPoint,
  type RouteResult,
  type TripSettings,
} from "./routes";

/** Travel times need Google's Routes API; there's no free fallback. */
export class NoRoutesKeyError extends Error {
  constructor() {
    super("Travel times need a Google server key (GOOGLE_MAPS_SERVER_KEY).");
  }
}

/**
 * One route from Google's Routes API (Compute Routes), on the server so the key stays private.
 * Returns null when Google finds no route (e.g. no transit there).
 *
 * ROUTES_API_BASE_URL points the call at another host; only the end-to-end tests set it, to a
 * local stand-in, so they never call a paid API.
 */
export async function computeRoute(
  origin: LatLngPoint,
  destination: LatLngPoint,
  settings: TripSettings,
  when: Date,
): Promise<RouteResult | null> {
  const key = process.env.GOOGLE_MAPS_SERVER_KEY;
  if (!key) throw new NoRoutesKeyError();
  const base = process.env.ROUTES_API_BASE_URL || "https://routes.googleapis.com";
  const res = await fetch(`${base}/directions/v2:computeRoutes`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": COMPUTE_ROUTES_FIELD_MASK,
    },
    body: JSON.stringify(computeRoutesBody(origin, destination, settings, when)),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Route request failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  return parseComputeRoutesResponse(await res.json());
}
