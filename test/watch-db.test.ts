import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { freshDb } from "./db";
import type { Db } from "@/db/client";
import * as repo from "@/db/repo";
import type { PlaceResult } from "@/lib/destinations";
import type { WatchUnit } from "@/lib/watch/types";

// The Review page's server actions, on a real database, with the sites answered from saved pages.
const state = vi.hoisted(() => ({ db: null as unknown as Db, places: [] as unknown[], searched: [] as string[] }));
vi.mock(import("@/db/client"), async (importOriginal) => ({ ...(await importOriginal()), getDb: async () => state.db }));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/lib/place-search", () => ({
  searchPlaces: async (q: string) => {
    state.searched.push(q);
    return state.places as PlaceResult[];
  },
}));
const { addMatchAction, checkSitesAction, deleteMatchAction } = await import("@/app/review/actions");

const page = (name: string) => readFileSync(`test/fixtures/watch/${name}.html`, "utf8");

beforeEach(async () => {
  state.db = await freshDb();
  state.places = [{ id: "p", name: "Here", address: "Here", lat: 34.01, lng: -118.4, category: null, googlePlaceId: null }];
  state.searched = [];
  vi.stubGlobal("fetch", async (input: string) => {
    const url = new URL(input);
    if (url.host === "rentcwp.com") {
      const id = /\/(\d+)$/.exec(url.pathname)?.[1];
      return new Response(page(id ? `cwp-unit-${id}` : "cwp-listings"));
    }
    if (url.host === "sternproperty.appfolio.com") return new Response(page("stern-listings"));
    if (url.host === "rstrents.com") return new Response(page("rst-search"));
    return new Response("Just a moment...", { status: 403 });
  });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await state.db.close();
});

const unit = (over: Partial<WatchUnit> = {}): WatchUnit => ({
  key: "k1",
  url: "https://rstrents.com/detail/x/1",
  address: "1 Main St, Los Angeles, CA 90034",
  unit: "4",
  rent: 3295,
  beds: 2,
  baths: 1.5,
  sqft: 943,
  photoUrl: "https://cdn.it49.com/a.webp",
  laundry: "yes",
  dogs: null,
  lat: null,
  lng: null,
  ...over,
});
const save = async (over: Partial<WatchUnit> = {}) => {
  await repo.saveWatchMatches(state.db, "rst", [unit(over)]);
  return (await repo.listWatchMatches(state.db)).find((m) => m.key === (over.key ?? "k1"))!;
};
const photoForm = () => {
  const fd = new FormData();
  fd.set("photo", new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" }));
  fd.set("photoThumbnail", new Blob([new Uint8Array([4, 5])], { type: "image/webp" }));
  fd.set("photoWidth", "800");
  fd.set("photoHeight", "600");
  return fd;
};
const keys = async () => (await repo.listWatchMatches(state.db)).map((m) => `${m.site}:${m.key}`).sort();

describe("W3: Check sites", () => {
  it("W3: saves every site's matches and reports each one; a blocked site doesn't stop the others", async () => {
    const result = await checkSitesAction();
    expect(result).toEqual({
      reports: [
        { site: "cwp", company: "Century West (CWP)", status: "ok", unitsRead: 21, matches: 2, newMatches: 2 },
        { site: "stern", company: "Stern", status: "ok", unitsRead: 43, matches: 1, newMatches: 1 },
        { site: "rst", company: "RST", status: "ok", unitsRead: 46, matches: 0, newMatches: 0 },
        { site: "lamanagement", company: "LA Management", status: "blocked", unitsRead: 0, matches: 0, newMatches: 0 },
      ],
    });
    expect(await repo.countWatchMatches(state.db)).toBe(3);
  });

  it("W5: units added or deleted never come back on a later check", async () => {
    await checkSitesAction();
    const [first, second, ...rest] = await repo.listWatchMatches(state.db);
    const collection = await repo.createCollection(state.db, "Westside");
    expect(await deleteMatchAction(first.id)).toEqual({});
    expect(await addMatchAction(second.id, collection, new FormData())).toMatchObject({ ok: true });

    const again = await checkSitesAction();
    expect("reports" in again && again.reports.map((r) => [r.matches, r.newMatches])).toEqual([
      [2, 0],
      [1, 0],
      [0, 0],
      [0, 0],
    ]);
    expect(await keys()).toEqual(rest.map((m) => `${m.site}:${m.key}`).sort());
  });
});

describe("W3/W5: saved matches", () => {
  it("W4: a match keeps everything the site gave, including what it doesn't state", async () => {
    expect(await save()).toEqual({ ...unit(), id: expect.any(String), site: "rst" });
    expect(await repo.getWatchMatch(state.db, (await save()).id)).toMatchObject({ dogs: null, laundry: "yes", baths: 1.5 });
  });

  it("W2: a saved match outside the area is hidden and not counted, but kept", async () => {
    await save();
    await save({ key: "far", address: "11155 Huston St, North Hollywood, CA 91601" });
    expect(await keys()).toEqual(["rst:k1"]);
    expect(await repo.countWatchMatches(state.db)).toBe(1);
    expect((await repo.listKnownWatchKeys(state.db)).get("rst")).toEqual(new Set(["k1", "far"]));
  });

  it("W5: a deleted match never comes back, and the same key on another site is another unit", async () => {
    const match = await save();
    await repo.deleteWatchMatch(state.db, match.id);
    expect(await repo.saveWatchMatches(state.db, "rst", [unit(), unit({ key: "k2" })])).toBe(1);
    expect(await repo.saveWatchMatches(state.db, "cwp", [unit()])).toBe(1);
    expect(await keys()).toEqual(["cwp:k1", "rst:k2"]);
    expect(await repo.listKnownWatchKeys(state.db)).toEqual(
      new Map([
        ["rst", new Set(["k1", "k2"])],
        ["cwp", new Set(["k1"])],
      ]),
    );
  });
});

describe("W5: Add to collection", () => {
  it("W5: creates a listing with what the match has, its photo, and a pin found from its address", async () => {
    const match = await save();
    const collection = await repo.createCollection(state.db, "Westside");
    const result = await addMatchAction(match.id, collection, photoForm());
    expect(result).toMatchObject({ ok: true, collectionName: "Westside", placed: true });
    expect(state.searched).toEqual(["1 Main St, Los Angeles, CA 90034"]);

    const [listing] = await repo.listCollectionListings(state.db, collection);
    expect(listing).toMatchObject({
      address: "1 Main St, Los Angeles, CA 90034",
      unit: "4",
      price: 3295,
      beds: 2,
      baths: 1.5,
      sqft: 943,
      url: "https://rstrents.com/detail/x/1",
      lat: 34.01,
      lng: -118.4,
    });
    const photo = await repo.getListingPhoto(state.db, listing.id, "full");
    expect([...photo!.bytes]).toEqual([1, 2, 3]);
    expect(await repo.countWatchMatches(state.db)).toBe(0);
  });

  it("W5: coordinates from the site are used as they are", async () => {
    const match = await save({ lat: 34.05, lng: -118.44 });
    const collection = await repo.createCollection(state.db, "Westside");
    await addMatchAction(match.id, collection, new FormData());
    expect(state.searched).toEqual([]);
    expect(await repo.listCollectionListings(state.db, collection)).toMatchObject([{ lat: 34.05, lng: -118.44 }]);
  });

  it("W5: an address that isn't found still adds the listing, without a pin", async () => {
    state.places = [];
    const match = await save();
    const collection = await repo.createCollection(state.db, "Westside");
    expect(await addMatchAction(match.id, collection, new FormData())).toMatchObject({ ok: true, placed: false });
    expect(await repo.listCollectionListings(state.db, collection)).toMatchObject([{ lat: null, lng: null }]);
  });

  it("W5: a match can't be added twice", async () => {
    const match = await save();
    const collection = await repo.createCollection(state.db, "Westside");
    await addMatchAction(match.id, collection, new FormData());
    expect(await addMatchAction(match.id, collection, new FormData())).toEqual({
      ok: false,
      error: "This unit is no longer in Review",
    });
    expect(await repo.listCollectionListings(state.db, collection)).toHaveLength(1);
  });

  it("W5: a failed add leaves the match in Review", async () => {
    const match = await save();
    const gone = await repo.createCollection(state.db, "Gone");
    await repo.deleteCollection(state.db, gone);
    expect(await addMatchAction(match.id, gone, new FormData())).toEqual({ ok: false, error: "Collection not found" });
    const facts = { ...unit(), title: null, price: 1, propertyType: null, availableDate: null, description: null };
    await expect(repo.addWatchMatchToCollection(state.db, match.id, gone, facts, null)).rejects.toThrow("Collection not found");
    expect(await keys()).toEqual(["rst:k1"]);
  });
});
