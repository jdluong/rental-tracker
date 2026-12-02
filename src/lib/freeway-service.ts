import "server-only";
import { freewayOverpassQuery, nearestFreewayPoint, type FreewayEnd, type FreewayRef } from "./freeways";

/**
 * D6: the nearest point (in a straight line) where a ramp joins a freeway in its direction, or
 * leaves it, from OpenStreetMap through the free public Overpass API, on the server. Null when
 * there's none within the search radius. Throws when Overpass fails: the public server is often
 * busy, so a failed lookup tries once more before giving up.
 *
 * OVERPASS_API_URL points the call at another host; the end-to-end tests set it to a local
 * stand-in, so they never call the public server.
 */
export async function findFreewayPoint(
  freeway: FreewayRef,
  near: { lat: number; lng: number },
  end: FreewayEnd,
): Promise<{ lat: number; lng: number } | null> {
  const url = process.env.OVERPASS_API_URL || "https://overpass-api.de/api/interpreter";
  const body = new URLSearchParams({ data: freewayOverpassQuery(freeway, near) });
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          // Overpass refuses requests without a client name.
          "User-Agent": "rental-tracker/0.1 (personal, low-volume)",
        },
        body,
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) throw new Error(`Overpass request failed (${res.status})`);
      return nearestFreewayPoint(await res.json(), near, end);
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}
