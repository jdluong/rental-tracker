import { afterEach, describe, expect, it, vi } from "vitest";
import {
  categoryText,
  filterDestinations,
  googleMapsUrl,
  isSaved,
  LISTING_BIAS_RADIUS_M,
  nominatimViewbox,
  normalizeBounds,
  parseNominatimResponse,
  parseTextSearchResponse,
  textSearchBody,
  type Destination,
} from "@/lib/destinations";
import { searchPlaces } from "@/lib/place-search";

const sfView = { south: 37.7, west: -122.5, north: 37.82, east: -122.35 };

describe("D11: search bias", () => {
  it("near the selected listing: a circle around it", () => {
    expect(textSearchBody("gym", { center: { lat: 37.77, lng: -122.42 } })).toEqual({
      textQuery: "gym",
      pageSize: 5,
      locationBias: {
        circle: { center: { latitude: 37.77, longitude: -122.42 }, radius: LISTING_BIAS_RADIUS_M },
      },
    });
  });

  it("with no listing selected: the map's view as a rectangle", () => {
    expect(textSearchBody("gym", { bounds: sfView }, "us")).toEqual({
      textQuery: "gym",
      pageSize: 5,
      regionCode: "us",
      locationBias: {
        rectangle: { low: { latitude: 37.7, longitude: -122.5 }, high: { latitude: 37.82, longitude: -122.35 } },
      },
    });
  });

  it("no bias without a selection or map view, or when the view spans half the world", () => {
    expect(textSearchBody("gym", null)).not.toHaveProperty("locationBias");
    expect(textSearchBody("gym", { bounds: { south: -60, west: -200, north: 80, east: 160 } })).not.toHaveProperty(
      "locationBias",
    );
  });

  it("wraps longitudes a wrapped-around map reports, keeping a view across the antimeridian", () => {
    expect(normalizeBounds({ south: 10, west: 170, north: 20, east: 190 })).toEqual({
      south: 10,
      north: 20,
      west: 170,
      east: -170,
    });
  });

  it("OpenStreetMap fallback: a viewbox around the listing, or the map's view", () => {
    expect(nominatimViewbox({ bounds: sfView })).toBe("-122.5,37.82,-122.35,37.7");
    const around = nominatimViewbox({ center: { lat: 37.77, lng: -122.42 } })!.split(",").map(Number);
    expect(around[0]).toBeLessThan(-122.42);
    expect(around[2]).toBeGreaterThan(-122.42);
    expect(around[1]).toBeGreaterThan(37.77);
    expect(around[3]).toBeLessThan(37.77);
    expect(nominatimViewbox(null)).toBeNull();
  });
});

describe("D4: place results", () => {
  it("reads Google's results, skipping places without a location", () => {
    expect(
      parseTextSearchResponse({
        places: [
          {
            id: "p1",
            displayName: { text: "Corner Grocery" },
            formattedAddress: "10 Market St, San Francisco, CA",
            location: { latitude: 37.79, longitude: -122.39 },
            primaryType: "grocery_store",
          },
          { id: "p2", displayName: { text: "Nowhere" }, formattedAddress: "?" },
        ],
      }),
    ).toEqual([
      {
        id: "p1",
        name: "Corner Grocery",
        address: "10 Market St, San Francisco, CA",
        lat: 37.79,
        lng: -122.39,
        category: "grocery_store",
        googlePlaceId: "p1",
      },
    ]);
  });

  it("no results when Google finds nothing or answers with something unexpected", () => {
    expect(parseTextSearchResponse({})).toEqual([]);
    expect(parseTextSearchResponse({ error: "nope" })).toEqual([]);
  });

  it("reads OpenStreetMap results, naming them after their first part when unnamed", () => {
    expect(
      parseNominatimResponse([
        { place_id: 7, name: "", display_name: "10 Market St, San Francisco", lat: "37.79", lon: "-122.39", type: "house" },
      ]),
    ).toEqual([
      {
        id: "7",
        name: "10 Market St",
        address: "10 Market St, San Francisco",
        lat: 37.79,
        lng: -122.39,
        category: "house",
        googlePlaceId: null,
      },
    ]);
  });

  it("shows a category as words", () => {
    expect(categoryText("grocery_store")).toBe("Grocery store");
    expect(categoryText(null)).toBe("");
  });

  it("recognizes a result already saved, by name and address", () => {
    const saved: Destination[] = [
      {
        id: "d1",
        name: "Gym",
        kind: "concrete",
        freeway: null,
        address: "1 Fit St",
        lat: 1,
        lng: 1,
        category: null,
        placeId: null,
      },
    ];
    expect(isSaved({ name: "gym ", address: "1 fit st" }, saved)).toBe(true);
    expect(isSaved({ name: "Gym", address: "2 Fit St" }, saved)).toBe(false);
  });
});

describe("D11: place search on the server", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  function stubFetch(body: unknown) {
    const fetch = vi.fn<(url: string | URL, init?: RequestInit) => Promise<Response>>(
      async () => new Response(JSON.stringify(body)),
    );
    vi.stubGlobal("fetch", fetch);
    return fetch;
  }

  it("with the server key: Google Text Search, the key in a header and the bias in the body", async () => {
    vi.stubEnv("GOOGLE_MAPS_SERVER_KEY", "server-key");
    vi.stubEnv("PLACES_API_BASE_URL", "");
    const fetch = stubFetch({
      places: [{ id: "p1", displayName: { text: "Gym" }, formattedAddress: "1 Fit St", location: { latitude: 1, longitude: 2 } }],
    });
    const results = await searchPlaces("gym", { center: { lat: 37.77, lng: -122.42 } });
    expect(results.map((r) => r.name)).toEqual(["Gym"]);
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://places.googleapis.com/v1/places:searchText");
    expect((init.headers as Record<string, string>)["X-Goog-Api-Key"]).toBe("server-key");
    expect(JSON.parse(init.body as string).locationBias.circle.center).toEqual({ latitude: 37.77, longitude: -122.42 });
  });

  it("without the server key: OpenStreetMap, biased with a viewbox", async () => {
    vi.stubEnv("GOOGLE_MAPS_SERVER_KEY", "");
    const fetch = stubFetch([{ place_id: 1, name: "Gym", display_name: "Gym, 1 Fit St", lat: "1", lon: "2" }]);
    const results = await searchPlaces("gym", { bounds: sfView });
    expect(results.map((r) => r.name)).toEqual(["Gym"]);
    const url = new URL(String(fetch.mock.calls[0][0]));
    expect(url.hostname).toBe("nominatim.openstreetmap.org");
    expect(url.searchParams.get("viewbox")).toBe("-122.5,37.82,-122.35,37.7");
  });

  it("fails loudly when the search service answers with an error", async () => {
    vi.stubEnv("GOOGLE_MAPS_SERVER_KEY", "server-key");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("denied", { status: 403 })));
    await expect(searchPlaces("gym", null)).rejects.toThrow("Place search failed (403)");
  });

  it("doesn't search for a single letter", async () => {
    const fetch = stubFetch([]);
    expect(await searchPlaces(" g ", null)).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("D15: Google Maps links", () => {
  const base = { name: "Corner Grocery", address: "10 Market St, San Francisco, CA", lat: 37.79, lng: -122.39 };
  const params = (u: string) => new URL(u).searchParams;

  it("opens the exact place when the place id is known", () => {
    const p = params(googleMapsUrl({ ...base, placeId: "ChIJabc" }));
    expect(p.get("api")).toBe("1");
    expect(p.get("query_place_id")).toBe("ChIJabc");
    expect(p.get("query")).toBe("Corner Grocery, 10 Market St, San Francisco, CA");
  });

  it("doesn't repeat a name the address already starts with", () => {
    const p = params(googleMapsUrl({ ...base, name: "10 Market St", placeId: null }));
    expect(p.get("query")).toBe("10 Market St, San Francisco, CA");
  });

  it("falls back to the location when there's no address", () => {
    expect(params(googleMapsUrl({ ...base, address: null, placeId: null })).get("query")).toBe("37.79,-122.39");
  });
});

describe("D11: filter saved destinations", () => {
  const d = (name: string, address: string | null, category: string | null): Destination => ({
    id: name,
    name,
    kind: "concrete",
    freeway: null,
    address,
    lat: 37.7,
    lng: -122.4,
    category,
    placeId: null,
  });
  const saved = [
    d("Work", "500 Office Rd, Oakland", null),
    d("Safeway", "2020 Market St, San Francisco", "grocery_store"),
    d("Climbing gym", "1 Fit St, Oakland", "gym"),
  ];
  const names = (q: string) => filterDestinations(saved, q).map((x) => x.name);

  it("matches the name, address or category, ignoring case", () => {
    expect(names("WORK")).toEqual(["Work"]);
    expect(names("oakland")).toEqual(["Work", "Climbing gym"]);
    expect(names("grocery store")).toEqual(["Safeway"]);
    expect(names("grocery_store")).toEqual(["Safeway"]);
  });

  it("needs every word typed, anywhere in the destination", () => {
    expect(names("gym oakland")).toEqual(["Climbing gym"]);
    expect(names("gym market")).toEqual([]);
  });

  it("an empty filter keeps every destination", () => {
    expect(names("  ")).toEqual(["Work", "Safeway", "Climbing gym"]);
  });
});
