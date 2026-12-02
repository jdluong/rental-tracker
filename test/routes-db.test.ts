import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshDatabaseUrl, freshDb } from "./db";
import type { Db } from "@/db/client";
import * as repo from "@/db/repo";
import { migrate, openDb } from "@/db/client";
import { migrations } from "@/db/migrations";
import { newDestinationSchema } from "@/lib/destinations";
import { listingFactsSchema } from "@/lib/listings";

let db: Db;
let collectionId: string;
let listingId: string;
let gymId: string;
let workId: string;

const facts = (over: Record<string, string> = {}) =>
  listingFactsSchema.parse({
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
    ...over,
  });
const place = (name: string, lat = 37.78) =>
  newDestinationSchema.parse({ name, address: `${name} St`, lat, lng: -122.41, category: null, placeId: null });

beforeEach(async () => {
  db = await freshDb();
  collectionId = await repo.createCollection(db, "SF search");
  listingId = await repo.createListingInCollection(db, collectionId, facts(), {}, null);
  gymId = (await repo.createDestination(db, place("Gym"))).id;
  workId = (await repo.createDestination(db, place("Work", 37.8))).id;
});
afterEach(async () => {
  await db.close();
});

const DRIVE = "drive|notolls|depart|weekday|09:00|America/Los_Angeles|to";
const route = (destinationId: string, tripKey = DRIVE, durationS = 720) => ({
  listingId,
  destinationId,
  tripKey,
  from: { lat: 37.76, lng: -122.43 },
  to: { lat: destinationId === gymId ? 37.78 : 37.8, lng: -122.41 },
  durationS,
  distanceM: 8369,
  polyline: "_p~iF~ps|U",
});

describe("D12: route cache", () => {
  it("returns cached routes for the trip asked about, and only those", async () => {
    await repo.saveRoute(db, route(gymId));
    await repo.saveRoute(db, route(workId, "walk|to", 2400));
    expect(
      await repo.getCachedRoutes(db, listingId, [
        { destinationId: gymId, tripKey: DRIVE },
        { destinationId: workId, tripKey: DRIVE },
      ]),
    ).toEqual([{ destinationId: gymId, tripKey: DRIVE, durationS: 720, distanceM: 8369, polyline: "_p~iF~ps|U" }]);
    expect(await repo.getCachedRoutes(db, listingId, [{ destinationId: workId, tripKey: "walk|to" }])).toEqual([
      expect.objectContaining({ destinationId: workId, durationS: 2400 }),
    ]);
  });

  it("saving again replaces the cached route", async () => {
    await repo.saveRoute(db, route(gymId, DRIVE, 720));
    await repo.saveRoute(db, route(gymId, DRIVE, 900));
    const cached = await repo.getCachedRoutes(db, listingId, [{ destinationId: gymId, tripKey: DRIVE }]);
    expect(cached.map((r) => r.durationS)).toEqual([900]);
  });

  it("ignores a route from where the listing used to be", async () => {
    await repo.saveRoute(db, route(gymId));
    expect(await repo.getCachedRoutes(db, listingId, [{ destinationId: gymId, tripKey: DRIVE }])).toHaveLength(1);
    await repo.updateListingInCollection(db, collectionId, listingId, facts({ lat: "37.7", lng: "-122.5" }), {}, [], null);
    expect(await repo.getCachedRoutes(db, listingId, [{ destinationId: gymId, tripKey: DRIVE }])).toEqual([]);
  });

  it("ignores a route once the listing's pin has moved even a meter", async () => {
    await repo.saveRoute(db, route(gymId));
    // About 1 m north: a deliberate move, so the route is calculated again.
    await repo.updateListingInCollection(db, collectionId, listingId, facts({ lat: "37.76001" }), {}, [], null);
    expect(await repo.getCachedRoutes(db, listingId, [{ destinationId: gymId, tripKey: DRIVE }])).toEqual([]);
  });

  it("routes expire after 30 days, and expired ones can be cleared", async () => {
    await repo.saveRoute(db, route(gymId));
    await repo.saveRoute(db, route(workId));
    await db.query("update route_cache set computed_at = now() - interval '31 days' where destination_id = $1", [gymId]);
    const keys = [
      { destinationId: gymId, tripKey: DRIVE },
      { destinationId: workId, tripKey: DRIVE },
    ];
    expect((await repo.getCachedRoutes(db, listingId, keys)).map((r) => r.destinationId)).toEqual([workId]);
    await repo.deleteExpiredRoutes(db);
    const [{ n }] = await db.query<{ n: number }>("select count(*)::int as n from route_cache");
    expect(Number(n)).toBe(1);
  });

  it("deleting a destination or a listing drops its routes", async () => {
    await repo.saveRoute(db, route(gymId));
    await repo.saveRoute(db, route(workId));
    await repo.deleteDestination(db, gymId);
    let [{ n }] = await db.query<{ n: number }>("select count(*)::int as n from route_cache");
    expect(Number(n)).toBe(1);
    await repo.deleteListing(db, listingId);
    [{ n }] = await db.query<{ n: number }>("select count(*)::int as n from route_cache");
    expect(Number(n)).toBe(0);
  });

  it("unknown ids find nothing rather than failing", async () => {
    expect(await repo.getCachedRoutes(db, "nope", [{ destinationId: gymId, tripKey: DRIVE }])).toEqual([]);
    expect(await repo.getCachedRoutes(db, listingId, [{ destinationId: "nope", tripKey: DRIVE }])).toEqual([]);
  });
});

describe("D12: a saved route is found again after a reload", () => {
  /**
   * A database whose server prints floats with 15 significant digits (extra_float_digits = 0), as
   * some hosts and poolers do. Coordinates that need 16-17 digits then come back slightly rounded.
   */
  async function fifteenDigitDb(): Promise<Db> {
    const url = await freshDatabaseUrl();
    if (!url) {
      const lite = await freshDb(); // PGlite: one session
      await lite.exec("set extra_float_digits = 0");
      return lite;
    }
    const setup = await openDb({ url });
    await setup.exec(
      "do $$ begin execute format('alter database %I set extra_float_digits = 0', current_database()); end $$",
    );
    await setup.close();
    return openDb({ url }); // new connections pick the setting up
  }

  it("even when its coordinates need more digits than the database prints", async () => {
    const pg = await fifteenDigitDb();
    try {
      const [{ efd }] = await pg.query<{ efd: string }>("select current_setting('extra_float_digits') as efd");
      expect(efd).toBe("0");
      const c = await repo.createCollection(pg, "LA search");
      const l = await repo.createListingInCollection(
        pg,
        c,
        facts({ lat: "34.018766199999996", lng: "-118.41544389999999" }),
        {},
        null,
      );
      // Google gives some places coordinates like these.
      const d = await repo.createDestination(pg, {
        ...place("Syndy House"),
        lat: 34.020218299999996,
        lng: -118.39829079999998,
      });
      // What Calculate does: read both locations, call Google, save the route with them.
      const from = (await repo.getListingLocation(pg, l))!;
      const [dest] = await repo.getDestinations(pg, [d.id]);
      const key = { destinationId: d.id, tripKey: DRIVE };
      await repo.saveRoute(pg, {
        listingId: l,
        ...key,
        from,
        to: { lat: dest.lat!, lng: dest.lng! },
        durationS: 540,
        distanceM: 3700,
        polyline: "x",
      });
      // What a reload does: look the route up again.
      expect(await repo.getCachedRoutes(pg, l, [key])).toEqual([expect.objectContaining({ durationS: 540 })]);
    } finally {
      await pg.close();
    }
  });
});

describe("D7: no per-destination direction", () => {
  it("the migration drops the override and keeps the destination and its cached routes", async () => {
    const old = await freshDb({ skipMigrations: true });
    try {
      const upTo = migrations.findIndex((m) => m.id === "008_drop_destination_direction");
      await migrate(old, migrations.slice(0, upTo));
      const c = await repo.createCollection(old, "SF search");
      const l = await repo.createListingInCollection(old, c, facts(), {}, null);
      // As production may hold it: a destination with a direction override, and a cached route.
      const [{ id }] = await old.query<{ id: string }>(
        `insert into destinations (name, address, lat, lng, direction)
         values ('Gym', '1 Fit St', 37.78, -122.41, 'from') returning id`,
      );
      await repo.saveRoute(old, { ...route(id), listingId: l, to: { lat: 37.78, lng: -122.41 } });
      await migrate(old);
      expect((await repo.listDestinations(old)).map((d) => [d.name, "direction" in d])).toEqual([["Gym", false]]);
      expect(await repo.getCachedRoutes(old, l, [{ destinationId: id, tripKey: DRIVE }])).toHaveLength(1);
    } finally {
      await old.close();
    }
  });
});

describe("D2: what a route is computed between", () => {
  it("a listing's location, or none", async () => {
    expect(await repo.getListingLocation(db, listingId)).toEqual({ lat: 37.76, lng: -122.43 });
    const c = await repo.createCollection(db, "Other");
    const unpinned = await repo.createListingInCollection(db, c, facts({ lat: "", lng: "" }), {}, null);
    expect(await repo.getListingLocation(db, unpinned)).toBeNull();
    expect(await repo.getListingLocation(db, "nope")).toBeNull();
  });

  it("destinations by id, skipping unknown ones", async () => {
    const found = await repo.getDestinations(db, [gymId, crypto.randomUUID(), "nope"]);
    expect(found.map((d) => d.name)).toEqual(["Gym"]);
  });
});

describe("D8: quick route cache", () => {
  const spot = { lat: 37.79, lng: -122.39 };
  const quick = (over: { durationS?: number; tripKey?: string } = {}) => ({
    listingId,
    tripKey: over.tripKey ?? DRIVE,
    from: { lat: 37.76, lng: -122.43 },
    to: spot,
    durationS: over.durationS ?? 540,
    distanceM: 3219,
    polyline: "_p~iF~ps|U",
  });
  const quickCount = async () =>
    Number((await db.query<{ n: number }>("select count(*)::int as n from quick_route_cache"))[0].n);

  it("finds a route by listing, place and trip; saving again replaces it", async () => {
    await repo.saveQuickRoute(db, quick());
    await repo.saveQuickRoute(db, quick({ durationS: 600 }));
    expect(await repo.getQuickRoute(db, listingId, spot, DRIVE)).toEqual({
      durationS: 600,
      distanceM: 3219,
      polyline: "_p~iF~ps|U",
    });
    expect(await quickCount()).toBe(1);
    expect(await repo.getQuickRoute(db, listingId, spot, DRIVE.replace("|to", "|from"))).toBeNull();
    expect(await repo.getQuickRoute(db, listingId, { lat: 37.791, lng: -122.39 }, DRIVE)).toBeNull();
    expect(await repo.getQuickRoute(db, "nope", spot, DRIVE)).toBeNull();
  });

  it("a listing that has moved since doesn't use it", async () => {
    await repo.saveQuickRoute(db, quick());
    await repo.updateListingInCollection(db, collectionId, listingId, facts({ lat: "37.76001" }), {}, [], null);
    expect(await repo.getQuickRoute(db, listingId, spot, DRIVE)).toBeNull();
  });

  it("quick routes expire after 30 days, and expired ones are cleared with the others", async () => {
    await repo.saveQuickRoute(db, quick());
    await db.query("update quick_route_cache set computed_at = now() - interval '31 days'");
    expect(await repo.getQuickRoute(db, listingId, spot, DRIVE)).toBeNull();
    await repo.deleteExpiredRoutes(db);
    expect(await quickCount()).toBe(0);
  });

  it("a place added as a destination takes over its quick routes, for every trip", async () => {
    await repo.saveQuickRoute(db, quick());
    await repo.saveQuickRoute(db, quick({ tripKey: DRIVE.replace("|to", "|from"), durationS: 660 }));
    const id = (await repo.createDestination(db, { ...place("Grocery"), ...spot })).id;
    await repo.adoptQuickRoutes(db, id, spot);
    const routes = await repo.getCachedRoutes(db, listingId, [
      { destinationId: id, tripKey: DRIVE },
      { destinationId: id, tripKey: DRIVE.replace("|to", "|from") },
    ]);
    expect(routes.map((r) => r.durationS).sort()).toEqual([540, 660]);
    expect(await quickCount()).toBe(0);
  });

  it("deleting a listing drops its quick routes", async () => {
    await repo.saveQuickRoute(db, quick());
    await repo.deleteListing(db, listingId);
    expect(await quickCount()).toBe(0);
  });
});

describe("D6: freeway destinations", () => {
  const freeway = { number: "405", networks: ["US:I" as const], direction: "N" as const };
  const entrance = { lat: 37.77, lng: -122.42 };

  it("D6: saves a freeway destination with no location, its freeway spelled out, and lists it", async () => {
    const d = await repo.createFreewayDestination(db, { name: "405 N", freeway });
    expect(d).toMatchObject({
      name: "405 N",
      kind: "freeway",
      freeway,
      address: "I-405 North",
      category: "freeway_entrance",
      lat: null,
      lng: null,
    });
    expect((await repo.listDestinations(db)).map((x) => x.name)).toEqual(["405 N", "Gym", "Work"]);
    expect(await repo.getDestinations(db, [d.id])).toEqual([d]);
  });

  it("D6: a freeway's cached route comes back with the entrance it went to", async () => {
    const id = (await repo.createFreewayDestination(db, { name: "405 N", freeway })).id;
    await repo.saveRoute(db, { ...route(id), to: entrance });
    const [cached] = await repo.getCachedRoutes(db, listingId, [{ destinationId: id, tripKey: DRIVE }]);
    expect(cached).toMatchObject({ destinationId: id, durationS: 720, place: entrance });
  });

  it("D6: the entrance found for a listing is reused for other trip settings in the same direction only", async () => {
    const id = (await repo.createFreewayDestination(db, { name: "405 N", freeway })).id;
    await repo.saveRoute(db, { ...route(id), to: entrance });
    expect(await repo.getCachedFreewayPoint(db, listingId, id, "to")).toEqual(entrance);
    // The other direction needs an exit, not this entrance.
    expect(await repo.getCachedFreewayPoint(db, listingId, id, "from")).toBeNull();
    // A listing moved since needs its own entrance.
    await repo.updateListingInCollection(db, collectionId, listingId, facts({ lat: "37.7", lng: "-122.5" }), {}, [], null);
    expect(await repo.getCachedFreewayPoint(db, listingId, id, "to")).toBeNull();
  });

  it("D6: the database refuses a freeway destination without its freeway", async () => {
    await expect(
      db.query("insert into destinations (name, kind) values ('405 N', 'freeway')"),
    ).rejects.toThrow();
  });
});
