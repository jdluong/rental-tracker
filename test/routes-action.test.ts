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
const { calculateRoutesAction, getCachedRoutesAction, quickRouteAction } = await import("@/app/actions");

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
  const cachedCount = async () =>
    Number((await state.db.query<{ n: string }>("select count(*) as n from route_cache"))[0].n);

  it("routes both ways with the trip's mode, whatever its direction, and caches nothing", async () => {
    vi.mocked(fetch).mockImplementation(async (_url, init) => {
      const body = JSON.parse((init as { body: string }).body);
      calls.push({ url: "", body });
      // 12 min there, 14 min back.
      const there = body.destination.location.latLng.latitude === 37.79;
      return new Response(JSON.stringify({ routes: [{ duration: there ? "720s" : "840s", distanceMeters: 1 }] }));
    });
    const result = await quickRouteAction(quick({ ...DEFAULT_TRIP, mode: "transit", direction: "from" }));
    expect(result).toEqual({ to: 720, from: 840 });
    expect(calls.map((c) => [c.body.origin, c.body.destination])).toEqual([
      [at(37.76, -122.43), at(37.79, -122.39)],
      [at(37.79, -122.39), at(37.76, -122.43)],
    ]);
    expect(calls.map((c) => c.body.travelMode)).toEqual(["TRANSIT", "TRANSIT"]);
    expect(await cachedCount()).toBe(0);
  });

  it("says when there's no route one way", async () => {
    vi.mocked(fetch).mockImplementationOnce(async () => new Response(JSON.stringify({})));
    const result = await quickRouteAction(quick());
    expect(result).toEqual({ to: null, from: 720 });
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
  });

  it("a listing without a location has no quick route", async () => {
    await state.db.query("update listings set lat = null, lng = null where id = $1", [listingId]);
    expect(await quickRouteAction(quick())).toEqual({ error: "This listing has no location on the map." });
    expect(calls).toHaveLength(0);
  });
});
