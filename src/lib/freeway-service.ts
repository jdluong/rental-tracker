import "server-only";
import { nearestRampPoint, type FreewayEnd, type FreewayRamps, type FreewayRef } from "./freeways";
import ramps from "./freeway-ramps.json";

/**
 * D6: the nearest point (in a straight line) where a ramp joins a freeway in its direction, or
 * leaves it, within the search radius; null when there's none. The ramps were extracted ahead of
 * time from OpenStreetMap (`npm run freeways:extract`), so this needs no request: the free public
 * Overpass servers are too often busy to ask while someone waits.
 */
export function findFreewayPoint(
  freeway: Pick<FreewayRef, "number" | "direction">,
  near: { lat: number; lng: number },
  end: FreewayEnd,
): { lat: number; lng: number } | null {
  return nearestRampPoint(ramps as unknown as FreewayRamps, freeway, near, end);
}
