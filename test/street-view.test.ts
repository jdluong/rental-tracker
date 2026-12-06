import { describe, expect, it } from "vitest";
import { headingBetween } from "@/lib/street-view";

describe("V6: Street View faces the listing", () => {
  const from = { lat: 37.75, lng: -122.42 };

  it("gives the compass heading from the panorama to the listing", () => {
    expect(headingBetween(from, { lat: 37.751, lng: -122.42 })).toBeCloseTo(0, 1); // north
    expect(headingBetween(from, { lat: 37.75, lng: -122.419 })).toBeCloseTo(90, 0); // east
    expect(headingBetween(from, { lat: 37.749, lng: -122.42 })).toBeCloseTo(180, 1); // south
    expect(headingBetween(from, { lat: 37.75, lng: -122.421 })).toBeCloseTo(270, 0); // west
  });

  it("stays between 0 and 360", () => {
    const h = headingBetween(from, { lat: 37.7505, lng: -122.4205 }); // north-west
    expect(h).toBeGreaterThan(270);
    expect(h).toBeLessThan(360);
  });
});
