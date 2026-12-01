import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshDb } from "./db";
import { migrate, type Db } from "@/db/client";
import { migrations } from "@/db/migrations";
import * as repo from "@/db/repo";
import { listingFactsSchema } from "@/lib/listings";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.close();
});

const facts = (over: Record<string, string> = {}) =>
  listingFactsSchema.parse({
    title: "",
    address: "123 Main St, San Francisco, CA",
    unit: "#4",
    lat: "37.77",
    lng: "-122.42",
    price: "$2,400",
    beds: "1",
    baths: "1.5",
    sqft: "650",
    propertyType: "apartment",
    availableDate: "2027-01-15",
    url: "zillow.com/homedetails/123",
    description: "",
    ...over,
  });

describe("database", () => {
  it("infra: migrations are idempotent", async () => {
    await migrate(db);
    await migrate(db);
    const rows = await db.query<{ id: string }>("select id from schema_migrations order by id");
    expect(rows.map((r) => r.id)).toEqual(migrations.map((m) => m.id));
  });

  it("L1: creates a collection, fields and a listing with values", async () => {
    const c = await repo.createCollection(db, "SF search");
    let fields = await repo.addField(db, c, { name: "Parking", type: "choice", options: ["none", "street", "garage"] });
    fields = await repo.addField(db, c, { name: "Laundry", type: "boolean" });
    const [parking, laundry] = fields;

    const f = facts();
    expect(f.unit).toBe("4");
    expect(f.price).toBe(2400);
    expect(f.url).toBe("https://zillow.com/homedetails/123");

    const id = await repo.createListingInCollection(db, c, f, { [parking.id]: "garage", [laundry.id]: true }, "nice");
    const list = await repo.listCollectionListings(db, c);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id,
      address: "123 Main St, San Francisco, CA",
      unit: "4",
      lat: 37.77,
      baths: 1.5,
      availableDate: "2027-01-15",
      notes: "nice",
      values: { [parking.id]: "garage", [laundry.id]: true },
    });
    expect(list[0].addedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect((await repo.listCollections(db))[0]).toMatchObject({ name: "SF search", listingCount: 1 });
  });

  it("L2: merges values on update and removes cleared keys", async () => {
    const c = await repo.createCollection(db, "A");
    const [a, b] = await repo.addField(db, c, { name: "A", type: "text" }).then(() =>
      repo.addField(db, c, { name: "B", type: "number" }),
    );
    const fields = await repo.addField(db, c, { name: "C", type: "text" });
    const untouched = fields[2];
    const id = await repo.createListingInCollection(
      db,
      c,
      facts(),
      { [a.id]: "x", [b.id]: 1, [untouched.id]: "keep me" },
      null,
    );
    // Change B, clear A, and say nothing about C: C must survive (merge, not replace).
    await repo.updateListingInCollection(db, c, id, facts({ price: "2500" }), { [b.id]: 2 }, [a.id], "n");
    const l = await repo.getCollectionListing(db, c, id);
    expect(l?.values).toEqual({ [b.id]: 2, [untouched.id]: "keep me" });
    expect(l?.price).toBe(2500);
    expect(l?.notes).toBe("n");
  });

  it("F1: converts or drops values when a field's type changes, and deletes values with the field", async () => {
    const c = await repo.createCollection(db, "A");
    const [f] = await repo.addField(db, c, { name: "Size", type: "text" });
    const id1 = await repo.createListingInCollection(db, c, facts(), { [f.id]: "700" }, null);
    const id2 = await repo.createListingInCollection(db, c, facts(), { [f.id]: "big" }, null);
    await repo.updateField(db, c, f.id, { type: "number", name: "Size (sq ft)" });
    expect((await repo.getCollectionListing(db, c, id1))?.values).toEqual({ [f.id]: 700 });
    expect((await repo.getCollectionListing(db, c, id2))?.values).toEqual({});
    expect((await repo.getCollection(db, c))?.fields[0]).toMatchObject({ name: "Size (sq ft)", type: "number" });

    await repo.deleteField(db, c, f.id);
    expect((await repo.getCollection(db, c))?.fields).toEqual([]);
    expect((await repo.getCollectionListing(db, c, id1))?.values).toEqual({});
  });

  it("L1: stores listings without a location", async () => {
    const c = await repo.createCollection(db, "A");
    const id = await repo.createListingInCollection(db, c, facts({ lat: "", lng: "" }), {}, null);
    expect(await repo.getCollectionListing(db, c, id)).toMatchObject({ lat: null, lng: null });
  });

  it("F1: rejects duplicate field names and handles bad ids", async () => {
    const c = await repo.createCollection(db, "A");
    await repo.addField(db, c, { name: "Parking", type: "text" });
    await expect(repo.addField(db, c, { name: "parking", type: "text" })).rejects.toThrow(/already exists/);
    expect(await repo.getCollection(db, "not-a-uuid")).toBeNull();
    expect(await repo.listCollectionListings(db, "nope")).toEqual([]);
  });

  it("F1: reorders fields, and moving past either end changes nothing", async () => {
    const c = await repo.createCollection(db, "A");
    await repo.addField(db, c, { name: "One", type: "text" });
    const [one, two] = await repo.addField(db, c, { name: "Two", type: "text" });
    expect((await repo.moveField(db, c, two.id, -1)).map((f) => f.name)).toEqual(["Two", "One"]);
    expect((await repo.moveField(db, c, two.id, -1)).map((f) => f.name)).toEqual(["Two", "One"]);
    expect((await repo.moveField(db, c, one.id, 1)).map((f) => f.name)).toEqual(["Two", "One"]);
    expect((await repo.moveField(db, c, two.id, 1)).map((f) => f.name)).toEqual(["One", "Two"]);
  });

  it("F1: removing an option clears values that used it; hiding a field keeps its values", async () => {
    const c = await repo.createCollection(db, "A");
    const [f] = await repo.addField(db, c, { name: "Parking", type: "choice", options: ["street", "garage"] });
    const street = await repo.createListingInCollection(db, c, facts(), { [f.id]: "street" }, null);
    const garage = await repo.createListingInCollection(db, c, facts(), { [f.id]: "garage" }, null);

    await repo.updateField(db, c, f.id, { visible: false });
    expect((await repo.getCollectionListing(db, c, street))?.values).toEqual({ [f.id]: "street" });

    await repo.updateField(db, c, f.id, { options: ["street"] });
    expect((await repo.getCollectionListing(db, c, street))?.values).toEqual({ [f.id]: "street" });
    expect((await repo.getCollectionListing(db, c, garage))?.values).toEqual({});
  });

  it("C1: counts listings per collection (an empty one has 0) and renames", async () => {
    const empty = await repo.createCollection(db, "Empty");
    const full = await repo.createCollection(db, "Full");
    await repo.createListingInCollection(db, full, facts(), {}, null);
    await repo.createListingInCollection(db, full, facts(), {}, null);
    const byName = (await repo.listCollections(db)).sort((x, y) => x.name.localeCompare(y.name));
    expect(byName).toEqual([
      { id: empty, name: "Empty", listingCount: 0 },
      { id: full, name: "Full", listingCount: 2 },
    ]);

    await repo.renameCollection(db, empty, "Renamed");
    expect((await repo.getCollection(db, empty))?.name).toBe("Renamed");
    await expect(repo.renameCollection(db, "00000000-0000-4000-8000-000000000000", "X")).rejects.toThrow(
      repo.NotFoundError,
    );
  });

  it("V1: lists a collection's listings newest first", async () => {
    const c = await repo.createCollection(db, "A");
    const first = await repo.createListingInCollection(db, c, facts({ address: "1 First St" }), {}, null);
    const second = await repo.createListingInCollection(db, c, facts({ address: "2 Second St" }), {}, null);
    // Make the order unambiguous even if both inserts land in the same clock tick.
    await db.query("update collection_listings set added_at = now() - interval '1 hour' where listing_id = $1", [first]);
    expect((await repo.listCollectionListings(db, c)).map((l) => l.id)).toEqual([second, first]);
  });

  it("L2/L3: a listing's values and notes belong to one collection; editing in one leaves the other alone", async () => {
    const a = await repo.createCollection(db, "A");
    const b = await repo.createCollection(db, "B");
    const [fa] = await repo.addField(db, a, { name: "Parking", type: "text" });
    const id = await repo.createListingInCollection(db, a, facts(), { [fa.id]: "garage" }, "note in A");
    // The same listing in a second collection (C2 will do this through the UI).
    await db.query(
      `insert into collection_listings (collection_id, listing_id, "values", notes) values ($1, $2, '{"f_bbbbbb": 7}'::jsonb, 'note in B')`,
      [b, id],
    );

    await repo.updateListingInCollection(db, a, id, facts({ price: "2600" }), { [fa.id]: "street" }, [], "edited in A");

    const inB = await repo.getCollectionListing(db, b, id);
    expect(inB?.values).toEqual({ f_bbbbbb: 7 });
    expect(inB?.notes).toBe("note in B");
    // Built-in facts are shared, so the price changed everywhere.
    expect(inB?.price).toBe(2600);
    expect((await repo.getCollectionListing(db, a, id))?.notes).toBe("edited in A");
  });

  it("F1: suggests field definitions from other collections, once per name", async () => {
    const a = await repo.createCollection(db, "A");
    const b = await repo.createCollection(db, "B");
    const current = await repo.createCollection(db, "Current");
    await repo.addField(db, a, { name: "Parking", type: "choice", options: ["none", "garage"] });
    await repo.addField(db, b, { name: "parking", type: "text" });
    await repo.addField(db, b, { name: "Pets", type: "boolean" });
    await repo.addField(db, current, { name: "Already here", type: "text" });

    const out = await repo.listFieldSuggestions(db, current);
    expect(out.map((f) => f.name.toLowerCase()).sort()).toEqual(["parking", "pets"]);
    expect(out.some((f) => f.name === "Already here")).toBe(false);
  });

  it("L4: upgrading to one link per listing keeps each listing's first link", async () => {
    const old = await freshDb({ skipMigrations: true });
    await migrate(old, migrations.slice(0, 1));
    const [{ id: withLinks }] = await old.query<{ id: string }>(
      `insert into listings (address, urls) values ('1 Main St', '["https://a.com/1", "https://b.com/2"]') returning id`,
    );
    const [{ id: without }] = await old.query<{ id: string }>(`insert into listings (address) values ('2 Main St') returning id`);

    await migrate(old);
    const rows = await old.query<{ id: string; url: string | null }>("select id, url from listings");
    expect(Object.fromEntries(rows.map((r) => [r.id, r.url]))).toEqual({ [withLinks]: "https://a.com/1", [without]: null });
    await old.close();
  });

  it("infra: upgrading repairs JSON the first release stored as strings, and keeps it usable", async () => {
    // What production looked like: each JSON value stored as a JSON string, and an edited
    // listing's values turned into an array of those strings.
    const old = await freshDb({ skipMigrations: true });
    await migrate(old, migrations.slice(0, 1));
    const field = { id: "f_park", name: "Parking", type: "text" };
    const str = (x: unknown) => JSON.stringify(JSON.stringify(x));
    const [{ id: c }] = await old.query<{ id: string }>(
      `insert into collections (name, fields) values ('Old', '${str([field])}') returning id`,
    );
    const [{ id: added }] = await old.query<{ id: string }>(
      `insert into listings (address, urls) values ('1 Main St', '${str(["https://a.com/1"])}') returning id`,
    );
    const [{ id: edited }] = await old.query<{ id: string }>(`insert into listings (address) values ('2 Main St') returning id`);
    await old.query(
      `insert into collection_listings (collection_id, listing_id, "values", label_ids) values
         ($1, $2, '${str({ f_park: "garage" })}', '${str([])}'),
         ($1, $3, jsonb_build_array('${str({ f_park: "street", gone: 1 })}'::jsonb, '${str({ f_park: "garage" })}'::jsonb), '[]')`,
      [c, added, edited],
    );

    await migrate(old);
    expect((await repo.getCollection(old, c))?.fields).toMatchObject([field]);
    const byId = Object.fromEntries((await repo.listCollectionListings(old, c)).map((l) => [l.id, l]));
    expect(byId[added].values).toEqual({ f_park: "garage" });
    expect(byId[added].url).toBe("https://a.com/1");
    expect(byId[edited].values).toEqual({ f_park: "garage", gone: 1 });

    // And the repaired rows take edits.
    await repo.updateListingInCollection(old, c, added, facts(), { f_park: "carport" }, [], "");
    expect((await repo.getCollectionListing(old, c, added))?.values).toEqual({ f_park: "carport" });
    await old.close();
  });

  it("infra: JSON is stored as objects and arrays, not as text", async () => {
    const c = await repo.createCollection(db, "Kinds");
    const [f] = await repo.addField(db, c, { name: "Parking", type: "text" });
    await repo.createListingInCollection(db, c, facts(), { [f.id]: "garage" }, null);
    const [kinds] = await db.query<{ fields: string; values: string }>(
      `select jsonb_typeof(c.fields) as fields, jsonb_typeof(cl."values") as values
       from collections c join collection_listings cl on cl.collection_id = c.id where c.id = $1`,
      [c],
    );
    expect(kinds).toEqual({ fields: "array", values: "object" });
  });

  it("L6: marking a listing no longer available applies in every collection and lists it last", async () => {
    const a = await repo.createCollection(db, "A");
    const b = await repo.createCollection(db, "B");
    const rented = await repo.createListingInCollection(db, a, facts({ address: "1 Rented St" }), {}, null);
    const open = await repo.createListingInCollection(db, a, facts({ address: "2 Open St" }), {}, null);
    // `rented` is the older listing; make it the newest so the default order would put it first.
    await db.query("update collection_listings set added_at = now() + interval '1 hour' where listing_id = $1", [rented]);
    await db.query(`insert into collection_listings (collection_id, listing_id) values ($1, $2)`, [b, rented]);

    await repo.setListingUnavailable(db, rented, true);
    expect((await repo.listCollectionListings(db, a)).map((l) => [l.id, l.unavailable])).toEqual([
      [open, false],
      [rented, true],
    ]);
    expect((await repo.getCollectionListing(db, b, rented))?.unavailable).toBe(true);

    await repo.setListingUnavailable(db, rented, false);
    expect((await repo.listCollectionListings(db, a)).map((l) => l.id)).toEqual([rented, open]);
    await expect(repo.setListingUnavailable(db, "00000000-0000-4000-8000-000000000000", true)).rejects.toThrow(
      repo.NotFoundError,
    );
  });

  it("L2: deleting a listing removes it from every collection, with its values and notes", async () => {
    const a = await repo.createCollection(db, "A");
    const b = await repo.createCollection(db, "B");
    const [f] = await repo.addField(db, a, { name: "Parking", type: "text" });
    const gone = await repo.createListingInCollection(db, a, facts({ address: "1 Gone St" }), { [f.id]: "garage" }, "n");
    const kept = await repo.createListingInCollection(db, a, facts({ address: "2 Kept St" }), {}, null);
    await db.query(`insert into collection_listings (collection_id, listing_id) values ($1, $2)`, [b, gone]);
    expect((await repo.getCollectionListing(db, a, gone))?.collectionCount).toBe(2);

    await repo.deleteListing(db, gone);
    expect((await repo.listCollectionListings(db, a)).map((l) => l.id)).toEqual([kept]);
    expect(await repo.listCollectionListings(db, b)).toEqual([]);
    expect(await db.query("select 1 from listings where id = $1", [gone])).toEqual([]);
    expect(await db.query("select 1 from collection_listings where listing_id = $1", [gone])).toEqual([]);
    await expect(repo.deleteListing(db, gone)).rejects.toThrow(repo.NotFoundError);
  });

  it("L2: removing a listing from one collection keeps it, and its values, in the others", async () => {
    const a = await repo.createCollection(db, "A");
    const b = await repo.createCollection(db, "B");
    const id = await repo.createListingInCollection(db, a, facts({ address: "1 Shared St" }), {}, "note in A");
    await db.query(
      `insert into collection_listings (collection_id, listing_id, "values", notes) values ($1, $2, '{"f_bbbbbb": 1}'::jsonb, 'note in B')`,
      [b, id],
    );

    await repo.removeListingFromCollection(db, a, id);
    expect(await repo.listCollectionListings(db, a)).toEqual([]);
    const inB = await repo.getCollectionListing(db, b, id);
    expect(inB).toMatchObject({ notes: "note in B", values: { f_bbbbbb: 1 }, collectionCount: 1 });
    await expect(repo.removeListingFromCollection(db, a, id)).rejects.toThrow(repo.NotFoundError);
  });

  it("C1: deleting a collection deletes listings only in it, and keeps those also in another", async () => {
    const doomed = await repo.createCollection(db, "Doomed");
    const other = await repo.createCollection(db, "Other");
    const onlyHere = await repo.createListingInCollection(db, doomed, facts({ address: "1 Only St" }), {}, null);
    const shared = await repo.createListingInCollection(db, doomed, facts({ address: "2 Shared St" }), {}, "here");
    await db.query("insert into collection_listings (collection_id, listing_id, notes) values ($1, $2, 'there')", [
      other,
      shared,
    ]);
    const elsewhere = await repo.createListingInCollection(db, other, facts({ address: "3 Else St" }), {}, null);
    await repo.setListingPhoto(db, onlyHere, {
      contentType: "image/webp",
      image: new Uint8Array([1]),
      thumbnail: new Uint8Array([2]),
      width: 1,
      height: 1,
    });

    expect(await repo.deleteCollection(db, doomed)).toBe(1);
    expect(await repo.getCollection(db, doomed)).toBeNull();
    expect((await repo.listCollections(db)).map((c) => c.name)).toEqual(["Other"]);
    const ids = (await db.query<{ id: string }>("select id from listings")).map((r) => r.id).sort();
    expect(ids).toEqual([shared, elsewhere].sort());
    expect(await db.query("select 1 from listing_photos")).toEqual([]);
    expect((await repo.getCollectionListing(db, other, shared))?.notes).toBe("there");
    await expect(repo.deleteCollection(db, doomed)).rejects.toThrow(repo.NotFoundError);
  });
});
