import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./db";
import type { Db } from "@/db/client";
import * as repo from "@/db/repo";
import { listingFactsSchema } from "@/lib/listings";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.close();
});

const facts = (address: string) =>
  listingFactsSchema.parse({
    title: "", address, unit: "", lat: "", lng: "", price: "", beds: "", baths: "", sqft: "",
    propertyType: "", availableDate: "", url: "", description: "",
  });

const addTo = (collectionId: string, listingId: string) =>
  db.query("insert into collection_listings (collection_id, listing_id) values ($1, $2)", [collectionId, listingId]);

describe("H1: favorites", () => {
  it("a heart belongs to one collection; removing it there leaves the other", async () => {
    const a = await repo.createCollection(db, "A");
    const b = await repo.createCollection(db, "B");
    const id = await repo.createListingInCollection(db, a, facts("1 Main St"), {}, null);
    await addTo(b, id);

    await repo.setFavorite(db, a, id, true);
    expect((await repo.getCollectionListing(db, a, id))?.isFavorite).toBe(true);
    expect((await repo.getCollectionListing(db, b, id))?.isFavorite).toBe(false);

    await repo.setFavorite(db, b, id, true);
    await repo.setFavorite(db, a, id, false);
    expect((await repo.getCollectionListing(db, a, id))?.isFavorite).toBe(false);
    expect((await repo.getCollectionListing(db, b, id))?.isFavorite).toBe(true);
  });

  it("the overall view lists each favorited listing once, with every collection it's favorited in", async () => {
    const a = await repo.createCollection(db, "Alpha");
    const b = await repo.createCollection(db, "Beta");
    const both = await repo.createListingInCollection(db, a, facts("1 Both St"), {}, null);
    await addTo(b, both);
    const onlyB = await repo.createListingInCollection(db, b, facts("2 Beta St"), {}, null);
    const notFavorite = await repo.createListingInCollection(db, a, facts("3 Plain St"), {}, null);
    await addTo(b, notFavorite);
    await repo.setFavorite(db, a, both, true);
    await repo.setFavorite(db, b, both, true);
    await repo.setFavorite(db, b, onlyB, true);

    const favorites = await repo.listFavorites(db);
    const byAddress = Object.fromEntries(
      favorites.map((f) => [f.listing.address, f.collections.map((c) => c.name).sort()]),
    );
    expect(byAddress).toEqual({ "1 Both St": ["Alpha", "Beta"], "2 Beta St": ["Beta"] });
    expect(await repo.countFavorites(db)).toBe(2);
  });

  it("listings no longer available come last in the overall view", async () => {
    const a = await repo.createCollection(db, "A");
    const gone = await repo.createListingInCollection(db, a, facts("1 Gone St"), {}, null);
    const open = await repo.createListingInCollection(db, a, facts("2 Open St"), {}, null);
    // Make `gone` the newest, so newest-first alone would put it first.
    await db.query("update listings set created_at = now() + interval '1 hour' where id = $1", [gone]);
    for (const id of [gone, open]) await repo.setFavorite(db, a, id, true);
    await repo.setListingUnavailable(db, gone, true);
    expect((await repo.listFavorites(db)).map((f) => f.listing.id)).toEqual([open, gone]);
  });

  it("favoriting a listing that isn't in the collection fails", async () => {
    const a = await repo.createCollection(db, "A");
    const b = await repo.createCollection(db, "B");
    const id = await repo.createListingInCollection(db, a, facts("1 Main St"), {}, null);
    await expect(repo.setFavorite(db, b, id, true)).rejects.toThrow(repo.NotFoundError);
    await expect(repo.setFavorite(db, a, "not-a-uuid", true)).rejects.toThrow(repo.NotFoundError);
  });
});
