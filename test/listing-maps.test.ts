import { describe, expect, it } from "vitest";
import { listingMapsUrl } from "@/lib/listings";

describe("V5: open a listing in Google Maps", () => {
  const params = (u: string) => new URL(u).searchParams;

  it("searches Google Maps for the listing's address", () => {
    const url = listingMapsUrl({ address: "1450 Valencia St, San Francisco, CA", lat: 37.75, lng: -122.42 });
    expect(url.startsWith("https://www.google.com/maps/search/")).toBe(true);
    expect(params(url).get("api")).toBe("1");
    expect(params(url).get("query")).toBe("1450 Valencia St, San Francisco, CA");
  });

  it("falls back to the location when the address is blank", () => {
    expect(params(listingMapsUrl({ address: "  ", lat: 37.75, lng: -122.42 })).get("query")).toBe("37.75,-122.42");
  });
});
