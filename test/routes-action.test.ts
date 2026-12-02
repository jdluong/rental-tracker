import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freshDb } from "./db";
import type { Db } from "@/db/client";
import * as repo from "@/db/repo";
import { newDestinationSchema } from "@/lib/destinations";
import { listingFactsSchema } from "@/lib/listings";
import { DEFAULT_TRIP } from "@/lib/routes";

// The server actions, on a real database, with Google's Routes API stubbed.
const state = vi.hoisted(() => ({ db: null as unknown as Db }));
vi.mock(import("@/db/client"), async (importOriginal) => ({
  ...(await importOriginal()),
  getDb: async () => state.db,
}));
vi.mock("next/cache", () => ({ refresh: () => {} }));
const { addDestinationAction, calculateRoutesAction, getCachedRoutesAction, quickRouteAction } = await import(
  "@/app/actions"
);

type RouteCall = { url: string; body: { origin: unknown; destination: unknown; travelMode: string } };
let calls: RouteCall[];
let listingId: string;
let gymId: string;
let workId: string;

const facts = listingFactsSchema.parse({
  title: "",
  address: "9 Oak Ave",
  unit: "",
  lat: "37.76",
  lng: "-122.43",
  price: "",
  beds: "",
  baths: "",
  sqft: "",
  propertyType: "",
  availableDate: "",
  url: "",
  description: "",
});
const at = (lat: number, lng: number) => ({ location: { latLng: { latitude: lat, longitude: lng } } });

beforeEach(async () => {
  state.db = await freshDb();
  const c = await repo.createCollection(state.db, "SF search");
  listingId = await repo.createListingInCollection(state.db, c, facts, {}, null);
  const place = (name: string, lat: number) =>
    newDestinationSchema.parse({ name, address: `${name} St`, lat, lng: -122.41, category: null, placeId: null });
  gymId = (await repo.createDestination(state.db, place("Gym", 37.78))).id;
  workId = (await repo.createDestination(state.db, place("Work", 37.8))).id;
  calls = [];
  vi.stubEnv("GOOGLE_MAPS_SERVER_KEY", "test-key");
  vi.stubEnv("ROUTES_API_BASE_URL", "");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      calls.push({ url, body });
      // No route to Work by transit.
      const none = body.travelMode === "TRANSIT" && body.destination.location.latLng.latitude === 37.8;
      return new Response(
        JSON.stringify(
          none ? {} : { routes: [{ duration: "720s", distanceMeters: 8369, polyline: { encodedPolyline: "_p~iF~ps|U" } }] },
        ),
      );
    }),
  );
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await state.db.close();
});

const request = (destinationIds: string[], settings = DEFAULT_TRIP) => ({
  listingId,
  settings,
  timeZone: "America/Los_Angeles",
  destinationIds,
});

describe("D12: calculate routes on request", () => {
  it("calculates each checked destination once, then serves it from the cache", async () => {
    const req = request([gymId, workId]);
    expect(await getCachedRoutesAction(req)).toEqual({ routes: [] });

    const first = await calculateRoutesAction(req);
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe("https://routes.googleapis.com/directions/v2:computeRoutes");
    expect("routes" in first && first.routes.map((r) => [r.destinationId, r.durationS])).toEqual([
      [gymId, 720],
      [workId, 720],
    ]);

    // Both users and every device share the cache: no new requests.
    const again = await calculateRoutesAction(req);
    expect(calls).toHaveLength(2);
    expect("routes" in again && again.routes).toHaveLength(2);
    const cached = await getCachedRoutesAction(req);
    expect("routes" in cached && cached.routes.map((r) => r.destinationId).sort()).toEqual([gymId, workId].sort());
  });

  it("D7: routes the trip's direction, e.g. from the destination to the listing", async () => {
    await calculateRoutesAction(request([gymId], { ...DEFAULT_TRIP, direction: "from" }));
    expect(calls[0].body.origin).toEqual(at(37.78, -122.41));
    expect(calls[0].body.destination).toEqual(at(37.76, -122.43));
    // The other direction is another route.
    await calculateRoutesAction(request([gymId]));
    expect(calls).toHaveLength(2);
    expect(calls[1].body.origin).toEqual(at(37.76, -122.43));
  });

  it("D7: other trip settings are another route", async () => {
    await calculateRoutesAction(request([gymId]));
    await calculateRoutesAction(request([gymId], { ...DEFAULT_TRIP, mode: "walk" }));
    expect(calls.map((c) => c.body.travelMode)).toEqual(["DRIVE", "WALK"]);
  });

  it("says which destinations have no route, and doesn't cache them", async () => {
    const req = request(
      [gymId, workId],
      { ...DEFAULT_TRIP, mode: "transit" },
    );
    const result = await calculateRoutesAction(req);
    expect("routes" in result && result.none?.map((n) => n.destinationId)).toEqual([workId]);
    const cached = await getCachedRoutesAction(req);
    expect("routes" in cached && cached.routes.map((r) => r.destinationId)).toEqual([gymId]);
  });

  it("a failed request is reported for that destination only", async () => {
    vi.mocked(fetch).mockImplementationOnce(async () => new Response("quota", { status: 429 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await calculateRoutesAction(
      request([gymId, workId]),
    );
    expect("routes" in result && result.failed?.length).toBe(1);
    expect("routes" in result && result.routes).toHaveLength(1);
  });

  it("without a Google server key it says so and calls nothing", async () => {
    vi.stubEnv("GOOGLE_MAPS_SERVER_KEY", "");
    const result = await calculateRoutesAction(request([gymId]));
    expect(result).toEqual({ error: expect.stringContaining("GOOGLE_MAPS_SERVER_KEY") });
    expect(calls).toHaveLength(0);
  });

  it("a listing without a location has no routes", async () => {
    await state.db.query("update listings set lat = null, lng = null where id = $1", [listingId]);
    const result = await calculateRoutesAction(request([gymId]));
    expect(result).toEqual({ error: "This listing has no location on the map." });
    expect(calls).toHaveLength(0);
  });

  it("rejects invalid trip settings", async () => {
    const result = await calculateRoutesAction(
      request([gymId], { ...DEFAULT_TRIP, time: "9 o'clock" }),
    );
    expect(result).toEqual({ error: "Invalid route request" });
    expect(calls).toHaveLength(0);
  });
});

describe("D8: quick route on a search result", () => {
  const place = { lat: 37.79, lng: -122.39 };
  const quick = (settings = DEFAULT_TRIP) => ({ listingId, settings, timeZone: "America/Los_Angeles", place });
  const count = async (table: string) =>
    Number((await state.db.query<{ n: string }>(`select count(*) as n from ${table}`))[0].n);
  const addPlace = () =>
    addDestinationAction({
      name: "Corner Grocery",
      address: "10 Market St",
      ...place,
      category: null,
      googlePlaceId: null,
    });

  it("routes in the trip's direction, with its mode", async () => {
    const result = await quickRouteAction(quick({ ...DEFAULT_TRIP, mode: "transit", direction: "from" }));
    expect(result).toEqual({ route: { durationS: 720, distanceM: 8369, polyline: "_p~iF~ps|U" } });
    expect(calls).toHaveLength(1);
    expect(calls[0].body.origin).toEqual(at(37.79, -122.39));
    expect(calls[0].body.destination).toEqual(at(37.76, -122.43));
    expect(calls[0].body.travelMode).toBe("TRANSIT");
  });

  it("asking again for the same listing, place and trip doesn't call Google; another trip does", async () => {
    await quickRouteAction(quick());
    expect(await quickRouteAction(quick())).toEqual({ route: expect.objectContaining({ durationS: 720 }) });
    expect(calls).toHaveLength(1);
    await quickRouteAction(quick({ ...DEFAULT_TRIP, direction: "from" }));
    expect(calls).toHaveLength(2);
  });

  it("adding the place keeps its route: it's cached for the new destination, with nothing to calculate", async () => {
    await quickRouteAction(quick());
    expect(await count("route_cache")).toBe(0);
    const added = await addPlace();
    if (!("id" in added)) throw new Error(added.error);
    const req = request([added.id]);
    const cached = await getCachedRoutesAction(req);
    expect("routes" in cached && cached.routes.map((r) => [r.destinationId, r.durationS])).toEqual([[added.id, 720]]);
    await calculateRoutesAction(req);
    expect(calls).toHaveLength(1); // only the quick route
    expect(await count("quick_route_cache")).toBe(0);
  });

  it("adding a place nobody routed caches nothing", async () => {
    await quickRouteAction({ ...quick(), place: { lat: 37.7, lng: -122.5 } });
    const added = await addPlace();
    if (!("id" in added)) throw new Error(added.error);
    expect(await count("route_cache")).toBe(0);
    expect(await count("quick_route_cache")).toBe(1);
  });

  it("says when there's no route, and asks Google again next time", async () => {
    vi.mocked(fetch).mockImplementationOnce(async () => new Response(JSON.stringify({})));
    expect(await quickRouteAction(quick())).toEqual({ route: null });
    await quickRouteAction(quick());
    expect(calls).toHaveLength(1); // the mocked "no route" call isn't recorded; this one is
  });

  it("without a Google server key it says so", async () => {
    vi.stubEnv("GOOGLE_MAPS_SERVER_KEY", "");
    expect(await quickRouteAction(quick())).toEqual({ error: expect.stringContaining("GOOGLE_MAPS_SERVER_KEY") });
    expect(calls).toHaveLength(0);
  });

  it("a failed request asks to try again", async () => {
    vi.mocked(fetch).mockImplementationOnce(async () => new Response("quota", { status: 429 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await quickRouteAction(quick())).toEqual({ error: "Couldn't calculate. Try again in a moment." });
    expect(await count("quick_route_cache")).toBe(0);
  });

  it("a listing without a location has no quick route", async () => {
    await state.db.query("update listings set lat = null, lng = null where id = $1", [listingId]);
    expect(await quickRouteAction(quick())).toEqual({ error: "This listing has no location on the map." });
    expect(calls).toHaveLength(0);
  });
});

describe("D6: calculating a freeway destination's route", () => {
  const entrance = { lat: 37.77, lng: -122.42 };
  const exitPoint = { lat: 37.75, lng: -122.42 };
  let overpassCalls: string[];
  let overpassAnswer: () => Response;
  // A freeway (nodes 1, 2), an on-ramp ending on it and an off-ramp leaving it.
  const ramps = {
    elements: [
      { type: "node", id: 1 },
      { type: "node", id: 2 },
      { type: "way", id: 10, nodes: [5, 1], geometry: [{ lat: 37.765, lon: -122.42 }, { lat: entrance.lat, lon: entrance.lng }] },
      { type: "way", id: 11, nodes: [2, 6], geometry: [{ lat: exitPoint.lat, lon: exitPoint.lng }, { lat: 37.755, lon: -122.42 }] },
    ],
  };

  beforeEach(() => {
    overpassCalls = [];
    overpassAnswer = () => new Response(JSON.stringify(ramps));
    vi.stubEnv("OVERPASS_API_URL", "https://overpass.test/api/interpreter");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: { body: string | URLSearchParams }) => {
        if (url.startsWith("https://overpass.test")) {
          overpassCalls.push(new URLSearchParams(init.body as URLSearchParams).get("data") ?? "");
          return overpassAnswer();
        }
        const body = JSON.parse(init.body as string);
        calls.push({ url, body });
        return new Response(
          JSON.stringify({ routes: [{ duration: "420s", distanceMeters: 2100, polyline: { encodedPolyline: "_p~iF~ps|U" } }] }),
        );
      }),
    );
  });

  const add405 = async () =>
    (await repo.createFreewayDestination(state.db, { name: "405 N", freeway: { number: "405", networks: ["US:I"], direction: "N" } })).id;

  it("D6: routes to the listing's nearest entrance, caches it, and reuses it for other trip settings", async () => {
    const id = await add405();
    const result = await calculateRoutesAction(request([id]));
    expect(result).toMatchObject({ routes: [{ destinationId: id, durationS: 420, place: entrance }] });
    expect(overpassCalls).toHaveLength(1);
    expect(overpassCalls[0]).toContain('[ref="405"]');
    expect(calls.at(-1)!.body.destination).toEqual(at(entrance.lat, entrance.lng));
    // Cached, with its entrance.
    expect(await getCachedRoutesAction(request([id]))).toMatchObject({ routes: [{ destinationId: id, place: entrance }] });
    // Another departure time: Google again, but the same entrance without asking Overpass.
    await calculateRoutesAction(request([id], { ...DEFAULT_TRIP, time: "17:30" }));
    expect(overpassCalls).toHaveLength(1);
    expect(calls.at(-1)!.body.destination).toEqual(at(entrance.lat, entrance.lng));
  });

  it("D6: from the destination to the listing, starts at the nearest exit off the freeway", async () => {
    const id = await add405();
    await calculateRoutesAction(request([id], { ...DEFAULT_TRIP, direction: "from" }));
    expect(calls.at(-1)!.body.origin).toEqual(at(exitPoint.lat, exitPoint.lng));
  });

  it("D6: no entrance near the listing is reported as such, without asking Google", async () => {
    overpassAnswer = () => new Response(JSON.stringify({ elements: [] }));
    const id = await add405();
    const result = await calculateRoutesAction(request([id]));
    expect(result).toMatchObject({ routes: [], noFreewayPoint: [{ destinationId: id }] });
    expect(calls).toHaveLength(0);
  });

  it("D6: Overpass failing (it's often busy) tries once more, then reports the route as failed", async () => {
    overpassAnswer = () => new Response("busy", { status: 504 });
    const id = await add405();
    const result = await calculateRoutesAction(request([id]));
    expect(result).toMatchObject({ routes: [], failed: [{ destinationId: id }] });
    expect(overpassCalls).toHaveLength(2);
  });
});
