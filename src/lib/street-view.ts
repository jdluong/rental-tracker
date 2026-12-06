/** Street View helpers (V6), kept free of the Google script so they can be tested on their own. */

export interface LatLngLiteral {
  lat: number;
  lng: number;
}

/** How far from a listing to look for a panorama, in meters: a street-facing photo, not the next block. */
export const STREET_VIEW_RADIUS_M = 75;

/**
 * The compass heading (degrees clockwise from north, 0–360) from one point to another, so Street View
 * opens at the nearest panorama facing the listing rather than down the street.
 */
export function headingBetween(from: LatLngLiteral, to: LatLngLiteral): number {
  const rad = Math.PI / 180;
  const φ1 = from.lat * rad;
  const φ2 = to.lat * rad;
  const Δλ = (to.lng - from.lng) * rad;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return ((Math.atan2(y, x) / rad) + 360) % 360;
}
