import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./db";
import type { Db } from "@/db/client";
import * as repo from "@/db/repo";
import { listingFactsSchema, type ListingFacts } from "@/lib/listings";
import type { FieldDef } from "@/lib/fields";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.close();
});

const facts = (over: Record<string, string> = {}): ListingFacts =>
  listingFactsSchema.parse({
    title: "",
    address: "123 Main St, San Francisco, CA",
    unit: "4",
    lat: "37.77",
    lng: "-122.42",
    price: "2400",
    beds: "1",
    baths: "1",
    sqft: "650",
    propertyType: "apartment",
    availableDate: "2027-01-15",
    url: "https://www.zillow.com/homedetails/123/",
    description: "",
    ...over,
  });

const photo = {
  contentType: "image/webp" as const,
  image: new Uint8Array([1, 2, 3]),
  thumbnail: new Uint8Array([4, 5]),
  width: 1600,
  height: 1200,
};

const byName = (fields: FieldDef[], name: string) => {
  const f = fields.find((x) => x.name === name);
  if (!f) throw new Error(`no field ${name}`);
  return f;
};

/** A collection with fields, labels and one fully filled-in listing (favorited, photo, unavailable). */
async function seed() {
  const c = await repo.createCollection(db, "SF search");
  await repo.addField(db, c, { name: "Parking", type: "choice", options: ["none", "street", "garage"] });
  await repo.addField(db, c, { name: "Pets", type: "multi_choice", options: ["cats", "dogs"] });
  const fields = await repo.addField(db, c, { name: "Commute", type: "number" });
  const labels = await repo.addLabel(db, c, { name: "Toured", color: "green" });
  const [toured] = labels;
  const parking = byName(fields, "Parking");
  const pets = byName(fields, "Pets");
  const commute = byName(fields, "Commute");
  const listingId = await repo.createListingInCollection(
    db,
    c,
    facts(),
    { [parking.id]: "garage", [pets.id]: ["cats"], [commute.id]: 25 },
    "Nice light",
    [toured.id],
  );
  await repo.setFavorite(db, c, listingId, true);
  await repo.setListingUnavailable(db, listingId, true);
  await repo.setListingPhoto(db, listingId, photo);
  return { c, listingId, parking, pets, commute, toured };
}

const one = async (collectionId: string) => {
  const list = await repo.listCollectionListings(db, collectionId);
  expect(list).toHaveLength(1);
  return list[0];
};

describe("C3: duplicate a collection", () => {
  it("C3: copies fields, labels, display settings and every listing under new ids", async () => {
    const s = await seed();
    await db.query(`update collections set display = '{"hidden":["sqft"]}'::jsonb where id = $1`, [s.c]);
    const original = await one(s.c);

    const copyId = await repo.duplicateCollection(db, s.c, "SF search copy");
    const copy = (await repo.getCollection(db, copyId))!;
    const src = (await repo.getCollection(db, s.c))!;
    expect(copy.name).toBe("SF search copy");
    expect(copy.fields.map((f) => ({ ...f, id: undefined }))).toEqual(src.fields.map((f) => ({ ...f, id: undefined })));
    expect(copy.labels.map((l) => ({ ...l, id: undefined }))).toEqual(src.labels.map((l) => ({ ...l, id: undefined })));
    const [display] = await db.query<{ display: unknown }>("select display from collections where id = $1", [copyId]);
    expect(display.display).toEqual({ hidden: ["sqft"] });
    // New field and label ids, with the values and labels remapped to them.
    for (const f of copy.fields) expect(src.fields.map((x) => x.id)).not.toContain(f.id);
    expect(src.labels.map((x) => x.id)).not.toContain(copy.labels[0].id);

    const l = await one(copyId);
    expect(l.id).not.toBe(original.id);
    expect(l).toMatchObject({
      address: original.address,
      unit: "4",
      price: 2400,
      url: original.url,
      unavailable: true,
      isFavorite: true,
      notes: "Nice light",
      labelIds: [copy.labels[0].id],
      // Date added and Date created keep their original values.
      addedAt: original.addedAt,
      createdAt: original.createdAt,
      collectionCount: 1,
    });
    expect(l.values).toEqual({
      [byName(copy.fields, "Parking").id]: "garage",
      [byName(copy.fields, "Pets").id]: ["cats"],
      [byName(copy.fields, "Commute").id]: 25,
    });
    expect(l.photoVersion).not.toBeNull();
    const p = await repo.getListingPhoto(db, l.id, "full");
    expect(p?.bytes).toEqual(Buffer.from([1, 2, 3]));
  });

  it("C3: editing a listing, field, label or note in either collection leaves the other unchanged", async () => {
    const s = await seed();
    const copyId = await repo.duplicateCollection(db, s.c, "Copy");
    const copy = (await repo.getCollection(db, copyId))!;
    const copied = await one(copyId);
    const before = await one(s.c);

    // In the copy: facts, a value, a note, the favorite, the photo, the unavailable mark.
    await repo.updateListingInCollection(
      db,
      copyId,
      copied.id,
      facts({ price: "3000" }),
      { [byName(copy.fields, "Parking").id]: "street" },
      [],
      "Edited in the copy",
    );
    await repo.setFavorite(db, copyId, copied.id, false);
    await repo.setListingUnavailable(db, copied.id, false);
    await repo.deleteListingPhoto(db, copied.id);
    // In the original: rename a field and a label, change a field's options, delete a label.
    await repo.updateField(db, s.c, s.parking.id, { name: "Car", type: "choice", options: ["garage"] });
    await repo.updateLabel(db, s.c, s.toured.id, { name: "Seen", color: "red" });

    const orig = await one(s.c);
    expect(orig.price).toBe(2400);
    expect(orig.notes).toBe("Nice light");
    expect(orig.isFavorite).toBe(true);
    expect(orig.unavailable).toBe(true);
    expect(orig.photoVersion).toBe(before.photoVersion);
    expect(orig.values[s.parking.id]).toBe("garage");

    const after = (await repo.getCollection(db, copyId))!;
    expect(after.fields).toEqual(copy.fields);
    expect(after.labels).toEqual([{ id: copy.labels[0].id, name: "Toured", color: "green" }]);
    const c = await one(copyId);
    expect(c.values[byName(copy.fields, "Parking").id]).toBe("street");
    expect(c.price).toBe(3000);

    // Deleting the label in the original doesn't take it off the copy.
    await repo.deleteLabel(db, s.c, s.toured.id);
    expect((await one(copyId)).labelIds).toEqual([copy.labels[0].id]);
  });

  it("C3: deleting either collection leaves the other intact", async () => {
    const s = await seed();
    const copyId = await repo.duplicateCollection(db, s.c, "Copy");
    const copied = await one(copyId);
    expect(await repo.deleteCollection(db, s.c)).toBe(1);
    const left = await one(copyId);
    expect(left.id).toBe(copied.id);
    expect(left.notes).toBe("Nice light");
    expect(await repo.getListingPhoto(db, copied.id, "thumb")).not.toBeNull();

    const again = await repo.duplicateCollection(db, copyId, "Third");
    expect(await repo.deleteCollection(db, again)).toBe(1);
    expect((await one(copyId)).id).toBe(copied.id);
  });

  it("C3: copies no cached routes", async () => {
    const s = await seed();
    await cacheRoute(s.listingId);
    const copyId = await repo.duplicateCollection(db, s.c, "Copy");
    const copied = await one(copyId);
    expect(await routeCount(copied.id)).toBe(0);
    expect(await routeCount(s.listingId)).toBe(1);
  });

  it("C3: a failure leaves no partial copy", async () => {
    const s = await seed();
    const before = await db.query("select id from collections");
    // An unknown collection, and a bad name partway (the check runs on insert).
    await expect(repo.duplicateCollection(db, "00000000-0000-4000-8000-000000000000", "x")).rejects.toThrow(
      repo.NotFoundError,
    );
    await expect(repo.duplicateCollection(db, s.c, "   ")).rejects.toThrow();
    expect(await db.query("select id from collections")).toHaveLength(before.length);
    expect(await db.query("select id from listings")).toHaveLength(1);
  });
});

async function cacheRoute(listingId: string) {
  const d = await repo.createDestination(db, { name: "Work", address: "1 Market St", lat: 37.79, lng: -122.39, category: null, placeId: null });
  await db.query(
    `insert into route_cache (listing_id, destination_id, trip_key, listing_lat, listing_lng, destination_lat,
                              destination_lng, duration_s, distance_m, polyline)
     values ($1, $2, 'k', 37.77, -122.42, 37.79, -122.39, 600, 3000, 'abc')`,
    [listingId, d.id],
  );
}
const routeCount = async (listingId: string) =>
  (await db.query("select 1 from route_cache where listing_id = $1", [listingId])).length;

describe("C4: copy or move a listing to another collection", () => {
  it("C4: values and labels survive a copy into an empty collection", async () => {
    const s = await seed();
    const target = await repo.createCollection(db, "LA search");
    const res = await repo.copyListingToCollection(db, { fromCollectionId: s.c, listingId: s.listingId, to: { collectionId: target } });
    expect(res.collectionId).toBe(target);

    const t = (await repo.getCollection(db, target))!;
    expect(t.fields.map((f) => [f.name, f.type])).toEqual([
      ["Parking", "choice"],
      ["Pets", "multi_choice"],
      ["Commute", "number"],
    ]);
    expect(t.labels.map((l) => [l.name, l.color])).toEqual([["Toured", "green"]]);
    // New ids: nothing is shared with the source.
    expect(t.fields.map((f) => f.id)).not.toContain(s.parking.id);
    expect(t.labels[0].id).not.toBe(s.toured.id);

    const orig = await one(s.c);
    const l = await one(target);
    expect(l.id).toBe(res.listingId);
    expect(l.id).not.toBe(s.listingId);
    expect(l.values).toEqual({
      [byName(t.fields, "Parking").id]: "garage",
      [byName(t.fields, "Pets").id]: ["cats"],
      [byName(t.fields, "Commute").id]: 25,
    });
    expect(l).toMatchObject({ labelIds: [t.labels[0].id], notes: "Nice light", isFavorite: true, unavailable: true });
    expect(l.photoVersion).not.toBeNull();
    // Date created is the original's; Date added is now.
    expect(l.createdAt).toBe(orig.createdAt);
    expect(Date.parse(l.addedAt)).toBeGreaterThanOrEqual(Date.parse(orig.addedAt));
    // The original is untouched.
    expect(orig.id).toBe(s.listingId);
    expect(orig.collectionCount).toBe(1);
  });

  it("C4: matches fields and labels by name and type, and adds a missing choice as an option", async () => {
    const s = await seed();
    const target = await repo.createCollection(db, "LA search");
    // Same name and type, but without "garage": the option is added, the field reused.
    await repo.addField(db, target, { name: "parking", type: "choice", options: ["street"] });
    // Same name, other type: a separate field is added rather than mixing types.
    await repo.addField(db, target, { name: "Commute", type: "text" });
    const before = await repo.addLabel(db, target, { name: "toured", color: "blue" });

    await repo.copyListingToCollection(db, { fromCollectionId: s.c, listingId: s.listingId, to: { collectionId: target } });
    const t = (await repo.getCollection(db, target))!;
    const parking = byName(t.fields, "parking");
    expect(parking.options).toEqual(["street", "garage"]);
    expect(t.fields.map((f) => [f.name, f.type])).toEqual([
      ["parking", "choice"],
      ["Commute", "text"],
      ["Pets", "multi_choice"],
      ["Commute (Number)", "number"],
    ]);
    expect(t.labels).toEqual(before);

    const l = await one(target);
    expect(l.values[parking.id]).toBe("garage");
    expect(l.values[byName(t.fields, "Commute (Number)").id]).toBe(25);
    expect(l.values[byName(t.fields, "Commute").id]).toBeUndefined();
    expect(l.labelIds).toEqual([before[0].id]);
  });

  it("C4: after a copy, editing either listing, field, label or note leaves the other unchanged", async () => {
    const s = await seed();
    const target = await repo.createCollection(db, "LA search");
    const { listingId: copyId } = await repo.copyListingToCollection(db, {
      fromCollectionId: s.c,
      listingId: s.listingId,
      to: { collectionId: target },
    });
    const t = (await repo.getCollection(db, target))!;

    await repo.updateListingInCollection(db, target, copyId, facts({ title: "Copy title" }), {}, [byName(t.fields, "Parking").id], "Copy note");
    await repo.setListingLabel(db, target, copyId, t.labels[0].id, false);
    await repo.setListingPhoto(db, copyId, { ...photo, image: new Uint8Array([9]) });
    await repo.updateField(db, s.c, s.pets.id, { name: "Animals", type: "multi_choice", options: ["dogs"] });
    await repo.updateLabel(db, s.c, s.toured.id, { name: "Visited", color: "red" });

    const orig = await one(s.c);
    expect(orig.title).toBeNull();
    expect(orig.notes).toBe("Nice light");
    expect(orig.labelIds).toEqual([s.toured.id]);
    expect(orig.values[s.parking.id]).toBe("garage");
    expect((await repo.getListingPhoto(db, s.listingId, "full"))?.bytes).toEqual(Buffer.from([1, 2, 3]));

    const after = (await repo.getCollection(db, target))!;
    expect(after.fields).toEqual(t.fields);
    expect(after.labels).toEqual(t.labels);
    expect((await one(target)).values[byName(t.fields, "Pets").id]).toEqual(["cats"]);
  });

  it("C4: deleting either collection leaves the other's listing intact", async () => {
    const s = await seed();
    const target = await repo.createCollection(db, "LA search");
    const { listingId: copyId } = await repo.copyListingToCollection(db, {
      fromCollectionId: s.c,
      listingId: s.listingId,
      to: { collectionId: target },
    });
    const third = await repo.createCollection(db, "Third");
    const { listingId: copy2 } = await repo.copyListingToCollection(db, {
      fromCollectionId: target,
      listingId: copyId,
      to: { collectionId: third },
    });

    expect(await repo.deleteCollection(db, s.c)).toBe(1);
    expect((await one(target)).id).toBe(copyId);
    expect(await repo.deleteCollection(db, third)).toBe(1);
    const left = await one(target);
    expect(left.id).toBe(copyId);
    expect(left.notes).toBe("Nice light");
    expect(await db.query("select id from listings where id = $1", [copy2])).toHaveLength(0);
  });

  it("C4: copies no cached routes", async () => {
    const s = await seed();
    await cacheRoute(s.listingId);
    const target = await repo.createCollection(db, "LA search");
    const { listingId } = await repo.copyListingToCollection(db, { fromCollectionId: s.c, listingId: s.listingId, to: { collectionId: target } });
    expect(await routeCount(listingId)).toBe(0);
  });

  it("C4: warns before copying a listing the target already has (same link, or same address and unit)", async () => {
    const s = await seed();
    const target = await repo.createCollection(db, "LA search");
    const copy = (allowDuplicate = false) =>
      repo.copyListingToCollection(db, { fromCollectionId: s.c, listingId: s.listingId, to: { collectionId: target }, allowDuplicate });

    // The same link, written differently.
    const sameLink = await repo.createListingInCollection(
      db,
      target,
      facts({ title: "Zillow one", address: "Elsewhere", unit: "", url: "http://zillow.com/homedetails/123?utm_source=x#top" }),
      {},
      null,
    );
    await expect(copy()).rejects.toMatchObject({ existingTitle: "Zillow one", reason: "url" });
    await repo.deleteListing(db, sameLink);

    // The same address and unit, spelled differently, with another link.
    await repo.createListingInCollection(
      db,
      target,
      facts({ title: "", address: "123 main street san francisco ca", unit: "Apt #4", url: "https://other.example/1" }),
      {},
      null,
    );
    const err = await copy().catch((e) => e);
    expect(err).toBeInstanceOf(repo.DuplicateListingError);
    expect(err.reason).toBe("address");
    expect(await repo.listCollectionListings(db, target)).toHaveLength(1);

    // Asked and confirmed: copies anyway.
    await copy(true);
    expect(await repo.listCollectionListings(db, target)).toHaveLength(2);
  });

  it("C4: another unit at the same address isn't a duplicate", async () => {
    const s = await seed();
    const target = await repo.createCollection(db, "LA search");
    await repo.createListingInCollection(db, target, facts({ unit: "5", url: "" }), {}, null);
    await repo.copyListingToCollection(db, { fromCollectionId: s.c, listingId: s.listingId, to: { collectionId: target } });
    expect(await repo.listCollectionListings(db, target)).toHaveLength(2);
  });

  it("C4: move removes the listing from the source, deleting the original when it's in no other collection", async () => {
    const s = await seed();
    const target = await repo.createCollection(db, "LA search");
    const res = await repo.copyListingToCollection(db, {
      fromCollectionId: s.c,
      listingId: s.listingId,
      to: { collectionId: target },
      move: true,
    });
    expect(await repo.listCollectionListings(db, s.c)).toHaveLength(0);
    expect((await one(target)).id).toBe(res.listingId);
    expect(await db.query("select id from listings where id = $1", [s.listingId])).toHaveLength(0);
    expect(await repo.getListingPhoto(db, s.listingId, "full")).toBeNull();
    expect(await repo.getListingPhoto(db, res.listingId, "full")).not.toBeNull();
  });

  it("C4: move keeps the original when it's still in another collection", async () => {
    const s = await seed();
    const target = await repo.createCollection(db, "LA search");
    const other = await repo.createCollection(db, "Other");
    // A listing shared by two collections (made directly: sharing comes with C2).
    await db.query("insert into collection_listings (collection_id, listing_id) values ($1, $2)", [other, s.listingId]);
    await repo.copyListingToCollection(db, { fromCollectionId: s.c, listingId: s.listingId, to: { collectionId: target }, move: true });
    expect(await repo.listCollectionListings(db, s.c)).toHaveLength(0);
    expect((await one(other)).id).toBe(s.listingId);
  });

  it("C4: copies into a collection created on the spot", async () => {
    const s = await seed();
    const res = await repo.copyListingToCollection(db, {
      fromCollectionId: s.c,
      listingId: s.listingId,
      to: { newCollectionName: "Brand new" },
      move: true,
    });
    const created = (await repo.getCollection(db, res.collectionId))!;
    expect(created.name).toBe("Brand new");
    expect(created.labels.map((l) => l.name)).toEqual(["Toured"]);
    expect((await one(res.collectionId)).id).toBe(res.listingId);
  });

  it("C4: a failure leaves nothing half-copied, not even the new collection", async () => {
    const s = await seed();
    const missing = "00000000-0000-4000-8000-000000000000";
    await expect(
      repo.copyListingToCollection(db, { fromCollectionId: s.c, listingId: missing, to: { newCollectionName: "Half" } }),
    ).rejects.toThrow(repo.NotFoundError);
    expect((await repo.listCollections(db)).map((c) => c.name)).toEqual(["SF search"]);
    await expect(
      repo.copyListingToCollection(db, { fromCollectionId: s.c, listingId: s.listingId, to: { collectionId: s.c } }),
    ).rejects.toThrow(/another collection/);
    expect(await db.query("select id from listings")).toHaveLength(1);
  });
});
